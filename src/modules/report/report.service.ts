import type { Readable } from "node:stream";
import { auditActor, type AuditLog } from "../../core/audit/index.js";
import {
  assertSiteAccess,
  getActorOrgId,
  siteFilter,
  type Actor,
} from "../../core/authorization/index.js";
import { randomToken, sha256 } from "../../core/crypto/index.js";
import { HttpError, toListResult } from "../../core/http/index.js";
import type { FileStorage } from "../../core/storage/index.js";
import { MessageKey } from "../../i18n/message-keys.js";
import { addDays, wallTimeToInstant } from "../transport/index.js";
import {
  findReport,
  MAX_REPORT_DAYS,
  REPORTS,
  type ReportDefinition,
} from "./report.catalogue.js";
import {
  toExportJobView,
  type ExportJob,
  type ExportJobView,
  type ReportContext,
  type ReportParams,
} from "./report.model.js";
import type {
  ExportJobsRepository,
  ReportRepository,
} from "./repository/index.js";
import type { ExportBody } from "./report.validation.js";

/** A download link works once, for this long. */
export const DOWNLOAD_LINK_TTL_SECONDS = 5 * 60;
/** Unfinished exports one user may have at a time. */
export const MAX_UNFINISHED_EXPORTS = 3;

export interface ReportRepos {
  reports: ReportRepository;
  jobs: ExportJobsRepository;
  audit: AuditLog;
  timezone(orgId: string): Promise<string>;
}

export interface CatalogueEntry {
  code: string;
  filters: string[];
  dateRange: boolean;
  maxDays: number;
  exportable: boolean;
}

/** Sites where the actor holds every one of `permissions` (null = all of them). */
function scopeFor(
  actor: Actor,
  permissions: ("report.view" | "passenger.view")[],
) {
  let sites: string[] | null = null;
  for (const permission of permissions) {
    const own = siteFilter(actor, permission);
    if (own === null) continue;
    sites = sites === null ? own : sites.filter((id) => own.includes(id));
  }
  return sites;
}

/** Converts DB values to the API's shapes: instants as ISO strings, numerics as numbers. */
export function formatRow(
  def: ReportDefinition,
  row: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const { key, type } of def.columns) {
    const value = row[key];
    if (value === null || value === undefined) out[key] = null;
    else if (type === "datetime")
      out[key] = new Date(value as Date).toISOString();
    else if (type === "number") out[key] = Number(value);
    else if (type === "boolean") out[key] = Boolean(value);
    else out[key] = String(value);
  }
  return out;
}

/**
 * Report catalogue, previews (paged JSON) and asynchronous CSV exports.
 * Every run is limited to the caller's report.view sites (and, for the
 * attendance report, their passenger.view sites) and to 31 days.
 */
export class ReportService {
  constructor(
    private readonly repos: ReportRepos,
    private readonly storage: FileStorage,
    private readonly offlineSeconds: number,
    private readonly now: () => Date = () => new Date(),
  ) {}

  catalogue(actor: Actor): CatalogueEntry[] {
    const exportable = actor.permissions.has("report.export");
    return REPORTS.filter(
      (r) => !r.requires || actor.permissions.has(r.requires),
    ).map((r) => ({
      code: r.code,
      filters: r.filters,
      dateRange: r.dateRange,
      maxDays: MAX_REPORT_DAYS,
      exportable,
    }));
  }

  private definition(actor: Actor, code: string): ReportDefinition {
    const def = findReport(code);
    if (!def || (def.requires && !actor.permissions.has(def.requires))) {
      throw new HttpError(404, MessageKey.REPORT_NOT_FOUND);
    }
    return def;
  }

  /** Validates the parameters against the report and the actor's scope. */
  private async context(
    actor: Actor,
    def: ReportDefinition,
    raw: ReportParams,
  ): Promise<{ params: ReportParams; ctx: ReportContext }> {
    const orgId = getActorOrgId(actor);
    const params: ReportParams = {};
    for (const key of def.filters) {
      if (raw[key] !== undefined) params[key] = raw[key];
    }
    if (def.dateRange) {
      if (!raw.from || !raw.to) {
        throw new HttpError(400, MessageKey.REPORT_RANGE_REQUIRED);
      }
      if (raw.to < raw.from) {
        throw new HttpError(400, MessageKey.REPORT_RANGE_INVALID);
      }
      if (addDays(raw.from, MAX_REPORT_DAYS - 1) < raw.to) {
        throw new HttpError(400, MessageKey.REPORT_RANGE_TOO_LONG, {
          maxDays: MAX_REPORT_DAYS,
        });
      }
      params.from = raw.from;
      params.to = raw.to;
    }
    const needs: ("report.view" | "passenger.view")[] = ["report.view"];
    if (def.requires === "passenger.view") needs.push("passenger.view");
    if (params.siteId) {
      for (const p of needs) assertSiteAccess(actor, p, params.siteId);
    }
    return {
      params,
      ctx: await this.buildContext(orgId, scopeFor(actor, needs), params),
    };
  }

  private async buildContext(
    orgId: string,
    sites: string[] | null,
    params: ReportParams,
  ): Promise<ReportContext> {
    let fromAt: Date | null = null;
    let toAt: Date | null = null;
    if (params.from && params.to) {
      const tz = await this.repos.timezone(orgId);
      fromAt = wallTimeToInstant(params.from, "00:00", tz);
      toAt = wallTimeToInstant(addDays(params.to, 1), "00:00", tz);
    }
    return {
      orgId,
      sites,
      params,
      fromAt,
      toAt,
      now: this.now(),
      offlineSeconds: this.offlineSeconds,
    };
  }

  async preview(
    actor: Actor,
    code: string,
    raw: ReportParams,
    page: number,
    pageSize: number,
  ) {
    const def = this.definition(actor, code);
    const { ctx } = await this.context(actor, def, raw);
    const [total, rows] = await Promise.all([
      this.repos.reports.count(def.code, ctx),
      this.repos.reports.page(def.code, ctx, pageSize, (page - 1) * pageSize),
    ]);
    const result = toListResult(
      rows.map((row) => formatRow(def, row)),
      total,
      page,
      pageSize,
    );
    return {
      data: { code: def.code, columns: def.columns, rows: result.data },
      meta: result.meta,
    };
  }

  async createExport(
    actor: Actor,
    code: string,
    body: ExportBody,
  ): Promise<ExportJobView> {
    const orgId = getActorOrgId(actor);
    const def = this.definition(actor, code);
    if (body.format !== "csv") {
      // PDF: no dependency-free renderer worth shipping (deferred).
      throw new HttpError(400, MessageKey.REPORT_FORMAT_UNSUPPORTED);
    }
    const { params, ctx } = await this.context(actor, def, body);
    if (
      (await this.repos.jobs.countUnfinished(orgId, actor.userId)) >=
      MAX_UNFINISHED_EXPORTS
    ) {
      throw new HttpError(429, MessageKey.REPORT_TOO_MANY_EXPORTS);
    }
    const job = await this.repos.jobs.create(orgId, {
      user_id: actor.userId,
      report_code: def.code,
      params,
      site_ids: ctx.sites,
    });
    await this.repos.audit.record({
      orgId,
      actor: auditActor(actor),
      action: "REPORT_EXPORT_REQUESTED",
      entityType: "report_export",
      entityId: job.id,
      data: { reportCode: def.code, params },
    });
    return toExportJobView(job);
  }

  async listExports(actor: Actor): Promise<ExportJobView[]> {
    return (
      await this.repos.jobs.listForUser(getActorOrgId(actor), actor.userId, 20)
    ).map(toExportJobView);
  }

  private async ownJob(actor: Actor, id: string): Promise<ExportJob> {
    const job = await this.repos.jobs.findForUser(
      getActorOrgId(actor),
      actor.userId,
      id,
    );
    if (!job) throw new HttpError(404, MessageKey.REPORT_EXPORT_NOT_FOUND);
    return job;
  }

  async getExport(actor: Actor, id: string): Promise<ExportJobView> {
    return toExportJobView(await this.ownJob(actor, id));
  }

  /**
   * A one-time link for the browser to fetch the file with (a plain
   * navigation can't send the Bearer token). Only the requester, while
   * still holding report.export in the same organisation, gets one.
   */
  async downloadLink(
    actor: Actor,
    id: string,
  ): Promise<{ url: string; expiresAt: string }> {
    const job = await this.ownJob(actor, id);
    if (
      job.status === "EXPIRED" ||
      (job.expires_at && new Date(job.expires_at) <= this.now())
    ) {
      throw new HttpError(410, MessageKey.REPORT_EXPORT_EXPIRED);
    }
    if (job.status !== "COMPLETED") {
      throw new HttpError(409, MessageKey.REPORT_EXPORT_NOT_READY);
    }
    const token = randomToken();
    const expiresAt = new Date(
      this.now().getTime() + DOWNLOAD_LINK_TTL_SECONDS * 1000,
    );
    if (
      !(await this.repos.jobs.setDownloadToken(
        job.organization_id,
        job.id,
        sha256(token),
        expiresAt,
      ))
    ) {
      throw new HttpError(409, MessageKey.REPORT_EXPORT_NOT_READY);
    }
    return {
      url: `/api/reports/exports/${job.id}/file?token=${token}`,
      expiresAt: expiresAt.toISOString(),
    };
  }

  /** Redeems a download link (once) and opens the file. */
  async openDownload(
    id: string,
    token: string,
  ): Promise<{ stream: Readable; fileName: string; sizeBytes: number | null }> {
    const job = token
      ? await this.repos.jobs.redeemToken(id, sha256(token))
      : undefined;
    const stream = job?.storage_key
      ? await this.storage.open(job.storage_key)
      : null;
    if (!job || !stream) {
      throw new HttpError(404, MessageKey.REPORT_DOWNLOAD_LINK_INVALID);
    }
    await this.repos.audit.record({
      orgId: job.organization_id,
      actor: { type: "USER", id: job.user_id },
      action: "REPORT_EXPORT_DOWNLOADED",
      entityType: "report_export",
      entityId: job.id,
      data: { reportCode: job.report_code },
    });
    const range =
      job.params.from && job.params.to
        ? `-${job.params.from}_${job.params.to}`
        : "";
    return {
      stream,
      fileName: `${job.report_code.toLowerCase().replaceAll("_", "-")}${range}.csv`,
      sizeBytes: job.size_bytes === null ? null : Number(job.size_bytes),
    };
  }

  /** The context of a queued job: its stored parameters and the requester's scope when queued. */
  jobContext(job: ExportJob): Promise<ReportContext> {
    return this.buildContext(job.organization_id, job.site_ids, job.params);
  }
}
