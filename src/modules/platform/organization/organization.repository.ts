import type { Knex } from "knex";
import { Tables } from "../../../core/db/index.js";
import type { PaginateResult } from "../../../core/repository/index.js";
import {
  OrganizationsRepository,
  type Organization,
} from "../../auth/index.js";
import type { OrgOption, OrgStatus, OrgUsage } from "./organization.model.js";

/** The platform's view of `organizations`: every tenant, listed and counted. */
export class PlatformOrganizationsRepository extends OrganizationsRepository {
  constructor(db: Knex) {
    super(db);
  }

  async paginateOrgs(query: {
    page: number;
    pageSize: number;
    search?: string;
    statuses?: string[];
    industries?: string[];
  }): Promise<PaginateResult<Organization>> {
    return this.paginate({
      page: query.page,
      pageSize: query.pageSize,
      search: query.search,
      searchColumns: ["name", "slug"],
      filters: { status: query.statuses, industry: query.industries },
      orderBy: [
        { column: "created_at", direction: "desc" },
        { column: "id", direction: "asc" },
      ],
    });
  }

  /** Picker rows: name or slug matches `search` (case-insensitive), by name. */
  async options(
    search: string | undefined,
    limit: number,
  ): Promise<OrgOption[]> {
    const q = this.query()
      .select("id", "name", "slug", "status")
      .orderByRaw("lower(name) asc")
      .orderBy("id", "asc")
      .limit(limit);
    if (search) {
      const pattern = `%${search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      q.where((w) =>
        w.whereILike("name", pattern).orWhereILike("slug", pattern),
      );
    }
    return (await q) as OrgOption[];
  }

  /** Inserts unless the slug is taken (also by a concurrent request); undefined then. */
  async insertIfSlugFree(
    row: Omit<Organization, "id">,
  ): Promise<Organization | undefined> {
    const [created] = (await this.query()
      .insert(row)
      .onConflict("slug")
      .ignore()
      .returning("*")) as Organization[];
    return created;
  }

  /** Moves the status only from one of `from`, in one UPDATE; undefined when it wasn't there. */
  async transitionStatus(
    id: string,
    from: OrgStatus[],
    to: OrgStatus,
    reason: string | null,
  ): Promise<Organization | undefined> {
    const [row] = (await this.query()
      .where({ id })
      .whereIn("status", from)
      .update({
        status: to,
        status_reason: reason,
        updated_at: this.db.fn.now(),
      })
      .returning("*")) as Organization[];
    return row;
  }

  async usageFor(orgIds: string[]): Promise<Map<string, OrgUsage>> {
    const map = new Map<string, OrgUsage>(
      orgIds.map((id) => [
        id,
        { users: 0, sites: 0, vehicles: 0, devices: 0, passengers: 0 },
      ]),
    );
    if (orgIds.length === 0) return map;
    const o = this.table;
    const rows = (await this.query()
      .whereIn(`${o}.id`, orgIds)
      .select(
        `${o}.id`,
        this.db.raw(
          `(SELECT count(*) FROM ${Tables.USERS} u WHERE u.organization_id = ${o}.id
            AND u.status IN ('INVITED', 'ACTIVE') AND u.persona <> 'rider')::int AS users`,
        ),
        this.db.raw(
          `(SELECT count(*) FROM ${Tables.SITES} s WHERE s.organization_id = ${o}.id
            AND s.deleted_at IS NULL)::int AS sites`,
        ),
        this.db.raw(
          `(SELECT count(*) FROM ${Tables.VEHICLES} v WHERE v.organization_id = ${o}.id
            AND v.deleted_at IS NULL)::int AS vehicles`,
        ),
        this.db.raw(
          `(SELECT count(*) FROM ${Tables.DEVICES} d WHERE d.organization_id = ${o}.id
            AND d.status IN ('ALLOCATED', 'INSTALLED'))::int AS devices`,
        ),
        this.db.raw(
          `(SELECT count(*) FROM ${Tables.PASSENGERS} p WHERE p.organization_id = ${o}.id
            AND p.status <> 'LEFT')::int AS passengers`,
        ),
      )) as ({ id: string } & OrgUsage)[];
    for (const { id, ...usage } of rows) map.set(id, usage);
    return map;
  }

  async countByStatus(): Promise<Record<OrgStatus, number>> {
    const counts: Record<OrgStatus, number> = {
      TRIAL: 0,
      ACTIVE: 0,
      SUSPENDED: 0,
      CANCELLED: 0,
    };
    const rows = (await this.query()
      .groupBy("status")
      .select("status")
      .count({ count: "*" })) as { status: OrgStatus; count: string }[];
    for (const row of rows) counts[row.status] = Number(row.count);
    return counts;
  }

  async latest(limit: number): Promise<Organization[]> {
    return (await this.query()
      .orderBy("created_at", "desc")
      .orderBy("id")
      .limit(limit)) as Organization[];
  }
}
