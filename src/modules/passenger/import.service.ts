import {
  assertSiteAccess,
  getActorOrgId,
  siteFilter,
  type Actor,
} from "../../core/authorization/index.js";
import { sha256 } from "../../core/crypto/index.js";
import {
  HttpError,
  toListResult,
  type ListQuery,
  type ListResult,
} from "../../core/http/index.js";
import {
  isUniqueViolation,
  type TransactionRunner,
} from "../../core/repository/index.js";
import { MessageKey } from "../../i18n/message-keys.js";
import type { Route, RouteStopRow } from "../transport/index.js";
import { CsvRowLimitError, parseCsv } from "./csv.js";
import {
  IMPORT_MAX_ROWS,
  IMPORT_MAX_STORED_ERRORS,
  RELATIONS,
  type ImportJob,
  type ImportJobView,
  type ImportRowError,
  type Passenger,
  type Relation,
} from "./passenger.model.js";
import type { PassengerRepos } from "./passenger.repos.js";
import {
  patchProfile,
  type LegInput,
  type PassengersService,
} from "./passenger.service.js";
import { EXTERNAL_ID, phone as phoneSchema } from "./passenger.validation.js";

const COLUMNS = [
  "external_id",
  "first_name",
  "last_name",
  "grade",
  "section",
  "guardian_name",
  "guardian_phone",
  "guardian_relation",
  "pickup_route_code",
  "pickup_stop_name",
  "drop_route_code",
  "drop_stop_name",
] as const;
type Column = (typeof COLUMNS)[number];
const REQUIRED: Column[] = ["external_id", "first_name"];
/** Progress is saved on the job every this many rows. */
const PROGRESS_EVERY = 100;

interface RowInput {
  row: number;
  externalId: string;
  firstName: string;
  lastName: string | null;
  grade: string | null;
  section: string | null;
  guardian: { name: string; phone: string; relation: Relation } | null;
  pickup: LegInput | null;
  drop: LegInput | null;
}

class RowError extends Error {
  constructor(
    readonly messageKey: string,
    readonly field: string | null = null,
  ) {
    super(messageKey);
  }
}

/** One error's key and field, whether a RowError or an HttpError from a shared check. */
function rowErrorOf(
  error: unknown,
): { messageKey: string; field: string | null } | null {
  if (error instanceof RowError) {
    return { messageKey: error.messageKey, field: error.field };
  }
  if (error instanceof HttpError) {
    const field = error.extra?.field;
    return {
      messageKey: error.messageKey,
      field: typeof field === "string" ? field : null,
    };
  }
  return null;
}

/**
 * CSV import of passengers for one site. Bounded: the body is capped at
 * 1 MiB before parsing (route), at most 5000 data rows, and the parser stops
 * at the limit. Each row is validated, then written in its own transaction
 * (so a bad row never leaves half a passenger) as an upsert keyed by
 * external_id: re-importing a file creates nothing new, it updates the same
 * rows — the import is idempotent. Guardians are linked by phone (sharing
 * accounts with siblings) and the transport legs are resolved by route code
 * and stop name within the site. Per-row errors are message keys with the
 * row number and column, kept on the job record.
 */
export class ImportService {
  constructor(
    private readonly repos: PassengerRepos,
    private readonly transaction: TransactionRunner<PassengerRepos>,
    private readonly passengers: PassengersService,
  ) {}

  private async view(orgId: string, job: ImportJob): Promise<ImportJobView> {
    const site = job.site_id
      ? await this.repos.sites.findById(orgId, job.site_id)
      : undefined;
    return {
      id: job.id,
      site: site ? { id: site.id, name: site.name } : null,
      status: job.status,
      fileName: job.file_name,
      totalRows: job.total_rows,
      createdCount: job.created_count,
      updatedCount: job.updated_count,
      failedCount: job.failed_count,
      errors: job.errors,
      createdAt: job.created_at.toISOString(),
      completedAt: job.completed_at?.toISOString() ?? null,
    };
  }

  async jobs(
    actor: Actor,
    query: ListQuery,
  ): Promise<ListResult<ImportJobView>> {
    const orgId = getActorOrgId(actor);
    const { data, total } = await this.repos.imports.paginateJobs(orgId, {
      page: query.page,
      pageSize: query.pageSize,
      visibleSiteIds: siteFilter(actor, "passenger.import"),
    });
    return toListResult(
      await Promise.all(data.map((job) => this.view(orgId, job))),
      total,
      query.page,
      query.pageSize,
    );
  }

  async job(actor: Actor, id: string): Promise<ImportJobView> {
    const orgId = getActorOrgId(actor);
    const job = await this.repos.imports.findById(orgId, id);
    if (!job || (job.site_id && !this.canSee(actor, job.site_id))) {
      throw new HttpError(404, MessageKey.PASSENGER_IMPORT_JOB_NOT_FOUND);
    }
    return this.view(orgId, job);
  }

  private canSee(actor: Actor, siteId: string): boolean {
    const sites = siteFilter(actor, "passenger.import");
    return sites === null || sites.includes(siteId);
  }

  /** Header → column index; 400 when a required column is missing. */
  private header(cells: string[]): Map<Column, number> {
    const index = new Map<Column, number>();
    cells.forEach((cell, i) => {
      const name = cell.toLowerCase().replace(/\s+/g, "_") as Column;
      if ((COLUMNS as readonly string[]).includes(name) && !index.has(name)) {
        index.set(name, i);
      }
    });
    const missing = REQUIRED.filter((c) => !index.has(c));
    if (missing.length > 0) {
      throw new HttpError(400, MessageKey.PASSENGER_IMPORT_MISSING_COLUMNS, {
        columns: missing,
      });
    }
    return index;
  }

  /** Validates one row's values (no database); throws RowError. */
  private parseRow(
    rowNumber: number,
    cells: string[],
    index: Map<Column, number>,
    resolveLeg: (code: string, stop: string, field: string) => LegInput | null,
  ): RowInput {
    const get = (c: Column) => {
      const i = index.get(c);
      return i === undefined ? "" : (cells[i] ?? "").trim();
    };
    const max = (c: Column, n: number) => {
      const v = get(c);
      if (v.length > n) {
        throw new RowError(MessageKey.PASSENGER_IMPORT_INVALID_VALUE, c);
      }
      return v || null;
    };
    const externalId = get("external_id");
    if (!EXTERNAL_ID.test(externalId)) {
      throw new RowError(
        MessageKey.PASSENGER_IMPORT_INVALID_VALUE,
        "external_id",
      );
    }
    const firstName = max("first_name", 120);
    if (!firstName) {
      throw new RowError(
        MessageKey.PASSENGER_IMPORT_INVALID_VALUE,
        "first_name",
      );
    }
    let guardian: RowInput["guardian"] = null;
    const rawPhone = get("guardian_phone");
    if (rawPhone) {
      const parsed = phoneSchema.safeParse(rawPhone);
      if (!parsed.success) {
        throw new RowError(
          MessageKey.PASSENGER_IMPORT_INVALID_VALUE,
          "guardian_phone",
        );
      }
      const relation = (get("guardian_relation").toUpperCase() ||
        "GUARDIAN") as Relation;
      if (!RELATIONS.includes(relation)) {
        throw new RowError(
          MessageKey.PASSENGER_IMPORT_INVALID_VALUE,
          "guardian_relation",
        );
      }
      guardian = {
        name: max("guardian_name", 120) ?? firstName,
        phone: parsed.data,
        relation,
      };
    }
    const leg = (kind: "pickup" | "drop") => {
      const code = get(`${kind}_route_code`);
      const stop = get(`${kind}_stop_name`);
      if (!code && !stop) return null;
      if (!code || !stop) {
        throw new RowError(
          MessageKey.PASSENGER_IMPORT_INVALID_VALUE,
          code ? `${kind}_stop_name` : `${kind}_route_code`,
        );
      }
      return resolveLeg(code, stop, kind);
    };
    return {
      row: rowNumber,
      externalId,
      firstName,
      lastName: max("last_name", 120),
      grade: max("grade", 30),
      section: max("section", 30),
      guardian,
      pickup: leg("pickup"),
      drop: leg("drop"),
    };
  }

  async import(
    actor: Actor,
    siteId: string,
    fileName: string | null,
    text: string,
  ): Promise<ImportJobView> {
    const orgId = getActorOrgId(actor);
    assertSiteAccess(actor, "passenger.import", siteId);
    if (!(await this.repos.sites.findById(orgId, siteId))) {
      throw new HttpError(404, MessageKey.SITE_NOT_FOUND);
    }
    let rows: string[][];
    try {
      rows = parseCsv(text, IMPORT_MAX_ROWS + 1);
    } catch (error) {
      if (error instanceof CsvRowLimitError) {
        throw new HttpError(413, MessageKey.PASSENGER_IMPORT_TOO_MANY_ROWS, {
          limit: IMPORT_MAX_ROWS,
        });
      }
      throw error;
    }
    if (rows.length < 2) {
      throw new HttpError(400, MessageKey.PASSENGER_IMPORT_EMPTY);
    }
    const index = this.header(rows[0]);
    const data = rows.slice(1);

    // Route codes and stop names of this site, resolved once per file.
    const routeCache = new Map<
      string,
      { route: Route; stops: RouteStopRow[] } | null
    >();
    const routeEntries = new Map<string, string>();
    for (const cells of data) {
      for (const kind of ["pickup", "drop"] as const) {
        const i = index.get(`${kind}_route_code`);
        const code = i === undefined ? "" : (cells[i] ?? "").trim();
        if (code) routeEntries.set(code.toUpperCase(), code);
      }
    }
    for (const code of routeEntries.keys()) {
      const route = await this.repos.routes.findByCode(orgId, siteId, code);
      routeCache.set(
        code,
        route
          ? {
              route,
              stops: await this.repos.routeStops.forRoutes(orgId, [route.id]),
            }
          : null,
      );
    }
    const resolveLeg = (code: string, stopName: string, kind: string) => {
      const entry = routeCache.get(code.toUpperCase());
      if (!entry) {
        throw new RowError(
          MessageKey.PASSENGER_IMPORT_ROUTE_NOT_FOUND,
          `${kind}_route_code`,
        );
      }
      const stop = entry.stops.find(
        (s) => s.name.toLowerCase() === stopName.toLowerCase(),
      );
      if (!stop) {
        throw new RowError(
          MessageKey.PASSENGER_STOP_NOT_ON_ROUTE,
          `${kind}_stop_name`,
        );
      }
      return { routeId: entry.route.id, stopId: stop.stop_id };
    };

    const job = await this.repos.imports.create(orgId, {
      site_id: siteId,
      file_name: fileName,
      file_sha256: sha256(text),
      total_rows: data.length,
      created_by: actor.userId,
    });
    const errors: ImportRowError[] = [];
    let failed = 0;
    let created = 0;
    let updated = 0;
    const fail = (
      row: number,
      externalId: string | null,
      e: { messageKey: string; field: string | null },
    ) => {
      failed += 1;
      if (errors.length < IMPORT_MAX_STORED_ERRORS) {
        errors.push({ row, externalId, ...e });
      }
    };

    // One "today" for the whole file, in the organisation's time zone.
    const today = await this.passengers.orgToday(orgId);
    try {
      const seen = new Set<string>();
      for (const [i, cells] of data.entries()) {
        const rowNumber = i + 2;
        let input: RowInput;
        try {
          input = this.parseRow(rowNumber, cells, index, resolveLeg);
        } catch (error) {
          const known = rowErrorOf(error);
          if (!known) throw error;
          const raw = index.has("external_id")
            ? (cells[index.get("external_id")!] ?? "").trim() || null
            : null;
          fail(rowNumber, raw, known);
          continue;
        }
        const key = input.externalId.toLowerCase();
        if (seen.has(key)) {
          fail(rowNumber, input.externalId, {
            messageKey: MessageKey.PASSENGER_IMPORT_DUPLICATE_ROW,
            field: "external_id",
          });
          continue;
        }
        seen.add(key);
        try {
          const outcome = await this.transaction((repos) =>
            this.writeRow(repos, orgId, actor, siteId, input, today),
          );
          if (outcome === "created") created += 1;
          else updated += 1;
        } catch (error) {
          const known = rowErrorOf(error);
          if (!known) throw error;
          fail(rowNumber, input.externalId, known);
        }
        if ((i + 1) % PROGRESS_EVERY === 0) {
          await this.repos.imports.save(orgId, job.id, {
            created_count: created,
            updated_count: updated,
            failed_count: failed,
          });
        }
      }
    } catch (error) {
      await this.repos.imports.save(orgId, job.id, {
        status: "FAILED",
        created_count: created,
        updated_count: updated,
        failed_count: failed,
        errors,
        completed_at: new Date(),
      });
      throw error;
    }
    const done = await this.repos.imports.save(orgId, job.id, {
      status: "COMPLETED",
      created_count: created,
      updated_count: updated,
      failed_count: failed,
      errors,
      completed_at: new Date(),
    });
    if (!done) {
      throw new HttpError(404, MessageKey.PASSENGER_IMPORT_JOB_NOT_FOUND);
    }
    return this.view(orgId, done);
  }

  /** Upserts one row's passenger, guardian and transport (one transaction). */
  private async writeRow(
    repos: PassengerRepos,
    orgId: string,
    actor: Actor,
    siteId: string,
    input: RowInput,
    today: string,
  ): Promise<"created" | "updated"> {
    await repos.passengers.lockOrganization(orgId);
    let passenger: Passenger | undefined =
      await repos.passengers.findByExternalId(orgId, siteId, input.externalId);
    const outcome = passenger ? "updated" : "created";
    const profile = { grade: input.grade, section: input.section };
    if (passenger) {
      passenger = await repos.passengers.update(orgId, passenger.id, {
        first_name: input.firstName,
        last_name: input.lastName,
        profile: patchProfile(passenger.profile, profile),
        updated_at: new Date(),
      });
    } else {
      await this.passengers.assertWithinPlan(repos, orgId);
      try {
        passenger = await repos.passengers.insert(orgId, {
          site_id: siteId,
          external_id: input.externalId,
          first_name: input.firstName,
          last_name: input.lastName,
          photo_url: null,
          photo_file_id: null,
          profile: patchProfile({}, profile),
          status: "ACTIVE",
          created_at: new Date(),
          updated_at: new Date(),
        });
      } catch (error) {
        if (isUniqueViolation(error, "passengers_site_external_uidx")) {
          throw new RowError(
            MessageKey.PASSENGER_EXTERNAL_ID_TAKEN,
            "external_id",
          );
        }
        throw error;
      }
    }
    const row = passenger!;
    if (input.guardian) {
      const { user } = await repos.parents.ensureParent(orgId, {
        name: input.guardian.name,
        phone: input.guardian.phone,
      });
      const existing = await repos.guardians.findLink(orgId, row.id, user.id);
      await this.passengers.link(repos, orgId, row.id, user.id, {
        relation: input.guardian.relation,
        isPrimary: existing?.is_primary,
        receivesAlerts: existing?.receives_alerts ?? true,
      });
    }
    if (input.pickup || input.drop) {
      const current = (
        await repos.assignments.currentFor(orgId, [row.id], today)
      ).get(row.id);
      const same =
        current &&
        current.pickup_route_id === (input.pickup?.routeId ?? null) &&
        current.pickup_stop_id === (input.pickup?.stopId ?? null) &&
        current.drop_route_id === (input.drop?.routeId ?? null) &&
        current.drop_stop_id === (input.drop?.stopId ?? null);
      if (!same) {
        await this.passengers.writeAssignment(
          repos,
          orgId,
          actor,
          row,
          { pickup: input.pickup, drop: input.drop },
          today,
          null,
        );
      }
    }
    return outcome;
  }
}
