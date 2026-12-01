// Public API of the report module.
import type { Knex } from "knex";
import type { Logger } from "pino";
import type { FileStorage } from "../../core/storage/index.js";
import { ExportWorker } from "./export-worker.js";
import { createReportRepos } from "./report.repos.js";
import { ReportService } from "./report.service.js";

export { createReportRouter } from "./route/index.js";
export { ExportWorker } from "./export-worker.js";
export type { ExportStats } from "./export-worker.js";
export { REPORTS, REPORT_CODES, MAX_REPORT_DAYS } from "./report.catalogue.js";
export { csvField } from "./csv.js";
export { ExportJobsRepository } from "./repository/index.js";

/** Metrics: unfinished export jobs across organisations. */
export function exportQueueDepth(
  db: Knex,
): Promise<{ queued: number; running: number }> {
  return createReportRepos(db).jobs.queueDepthAcrossOrgs();
}

/** The export loop worker.ts runs (also used by tests to drain the queue). */
export function createExportWorker(deps: {
  db: Knex;
  storage: FileStorage;
  logger: Logger;
  offlineSeconds: number;
  intervalMs: number;
  maxRows: number;
  retentionDays: number;
}): ExportWorker {
  const repos = createReportRepos(deps.db);
  return new ExportWorker(
    repos,
    new ReportService(repos, deps.storage, deps.offlineSeconds),
    deps.storage,
    deps.logger,
    {
      intervalMs: deps.intervalMs,
      maxRows: deps.maxRows,
      retentionDays: deps.retentionDays,
    },
  );
}

/**
 * Retention job for the worker's maintenance scheduler: deletes the files
 * of exports past `expires_at` and marks the jobs EXPIRED.
 */
export function exportRetentionJob(storage: FileStorage) {
  return {
    name: "report-exports",
    async run(trx: Knex): Promise<number> {
      const jobs = createReportRepos(trx).jobs;
      const due = await jobs.lockExpired(200);
      for (const job of due) {
        if (job.storage_key) await storage.delete(job.storage_key);
        await jobs.markExpired(job.id);
      }
      return due.length;
    },
  };
}
