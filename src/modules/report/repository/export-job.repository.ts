import type { Knex } from "knex";
import { Tables } from "../../../core/db/index.js";
import { TenantRepository } from "../../../core/repository/index.js";
import type { ReportCode } from "../report.catalogue.js";
import type { ExportJob, ReportParams } from "../report.model.js";

const T = Tables.REPORT_EXPORT_JOBS;

/**
 * report_export_jobs. Requesters see only their own jobs; the worker claims
 * across organisations through the explicitly named `claim`, and a download
 * link is redeemed by job id + token hash (`redeemToken`).
 */
export class ExportJobsRepository extends TenantRepository<ExportJob> {
  constructor(db: Knex) {
    super(db, Tables.REPORT_EXPORT_JOBS);
  }

  async create(
    orgId: string,
    row: {
      user_id: string;
      report_code: ReportCode;
      params: ReportParams;
      site_ids: string[] | null;
    },
  ): Promise<ExportJob> {
    const [created] = (await this.db(T)
      .insert({
        organization_id: orgId,
        user_id: row.user_id,
        report_code: row.report_code,
        format: "csv",
        params: JSON.stringify(row.params),
        site_ids: row.site_ids,
      })
      .returning("*")) as ExportJob[];
    return created;
  }

  /** Metrics (all organisations): unfinished jobs by status. */
  async queueDepthAcrossOrgs(): Promise<{ queued: number; running: number }> {
    const rows = (await this.db(T)
      .whereIn("status", ["QUEUED", "RUNNING"])
      .groupBy("status")
      .select("status")
      .count({ n: "*" })) as { status: string; n: string }[];
    const of = (status: string) =>
      Number(rows.find((r) => r.status === status)?.n ?? 0);
    return { queued: of("QUEUED"), running: of("RUNNING") };
  }

  async listForUser(
    orgId: string,
    userId: string,
    limit: number,
  ): Promise<ExportJob[]> {
    return (await this.scoped(orgId)
      .where({ user_id: userId })
      .orderBy([
        { column: "created_at", order: "desc" },
        { column: "id", order: "desc" },
      ])
      .limit(limit)) as ExportJob[];
  }

  async findForUser(
    orgId: string,
    userId: string,
    id: string,
  ): Promise<ExportJob | undefined> {
    return this.findOne(orgId, { id, user_id: userId });
  }

  async countUnfinished(orgId: string, userId: string): Promise<number> {
    const [{ count }] = (await this.scoped(orgId)
      .where({ user_id: userId })
      .whereIn("status", ["QUEUED", "RUNNING"])
      .count({ count: "*" })) as { count: string }[];
    return Number(count);
  }

  /**
   * Takes the oldest due job: QUEUED, or RUNNING whose lease ran out (a
   * crashed worker). FOR UPDATE SKIP LOCKED lets any number of workers poll
   * without taking the same job; the lease marks it theirs.
   */
  async claim(leaseSeconds: number): Promise<ExportJob | undefined> {
    return this.db.transaction(async (trx) => {
      const job = (await trx(T)
        .whereIn("status", ["QUEUED", "RUNNING"])
        .where((q) =>
          q
            .whereNull("locked_until")
            .orWhere("locked_until", "<", trx.fn.now()),
        )
        .orderBy("created_at")
        .forUpdate()
        .skipLocked()
        .first()) as ExportJob | undefined;
      if (!job) return undefined;
      const [claimed] = (await trx(T)
        .where({ id: job.id })
        .update({
          status: "RUNNING",
          attempts: trx.raw("attempts + 1"),
          locked_until: trx.raw("now() + make_interval(secs => ?)", [
            leaseSeconds,
          ]),
          started_at: trx.fn.now(),
        })
        .returning("*")) as ExportJob[];
      return claimed;
    });
  }

  async complete(
    id: string,
    result: {
      row_count: number;
      size_bytes: number;
      storage_key: string;
      expires_at: Date;
    },
  ): Promise<void> {
    await this.db(T)
      .where({ id, status: "RUNNING" })
      .update({
        ...result,
        status: "COMPLETED",
        locked_until: null,
        error_key: null,
        completed_at: this.db.fn.now(),
      });
  }

  async fail(id: string, errorKey: string): Promise<void> {
    await this.db(T).where({ id }).update({
      status: "FAILED",
      locked_until: null,
      error_key: errorKey,
      completed_at: this.db.fn.now(),
    });
  }

  /** Back to the queue after a transient failure (retried after `delaySeconds`). */
  async retryLater(id: string, delaySeconds: number): Promise<void> {
    await this.db(T)
      .where({ id })
      .update({
        status: "QUEUED",
        locked_until: this.db.raw("now() + make_interval(secs => ?)", [
          delaySeconds,
        ]),
      });
  }

  async setDownloadToken(
    orgId: string,
    id: string,
    hash: string,
    expiresAt: Date,
  ): Promise<boolean> {
    const n = (await this.scoped(orgId)
      .where({ id, status: "COMPLETED" })
      .update({
        download_token_hash: hash,
        download_token_expires_at: expiresAt,
      })) as number;
    return n > 0;
  }

  /**
   * Single use: clears the token in the same statement that checks it, so
   * two requests with one link can't both download.
   */
  async redeemToken(id: string, hash: string): Promise<ExportJob | undefined> {
    const [row] = (await this.db(T)
      .where({ id, download_token_hash: hash, status: "COMPLETED" })
      .where("download_token_expires_at", ">", this.db.fn.now())
      .where("expires_at", ">", this.db.fn.now())
      .update({ download_token_hash: null, download_token_expires_at: null })
      .returning("*")) as ExportJob[];
    return row;
  }

  /** Completed jobs past retention (the cleanup job deletes their files). */
  async lockExpired(limit: number): Promise<ExportJob[]> {
    return (await this.db(T)
      .where({ status: "COMPLETED" })
      .where("expires_at", "<=", this.db.fn.now())
      .orderBy("expires_at")
      .limit(limit)
      .forUpdate()
      .skipLocked()) as ExportJob[];
  }

  async markExpired(id: string): Promise<void> {
    await this.db(T).where({ id }).update({
      status: "EXPIRED",
      storage_key: null,
      download_token_hash: null,
      download_token_expires_at: null,
    });
  }
}
