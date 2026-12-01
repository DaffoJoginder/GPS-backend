// Public API of the system module: audit log reads, file uploads, retention jobs.
import type { Knex } from "knex";
import type { Logger } from "pino";
import { MaintenanceScheduler, type MaintenanceJob } from "./maintenance.js";

export { createSystemRouter } from "./route/index.js";
export { MaintenanceScheduler, rateLimitCleanupJob } from "./maintenance.js";
export type { MaintenanceJob, MaintenanceResult } from "./maintenance.js";
export { sniffMime, safeFileName, FILE_PURPOSES } from "./file-sniff.js";

/** The worker's retention loop over the given jobs (one instance at a time per job). */
export function createMaintenanceScheduler(deps: {
  db: Knex;
  jobs: MaintenanceJob[];
  logger: Logger;
  intervalSeconds: number;
}): MaintenanceScheduler {
  return new MaintenanceScheduler(
    deps.db,
    deps.jobs,
    deps.logger,
    deps.intervalSeconds * 1000,
  );
}
