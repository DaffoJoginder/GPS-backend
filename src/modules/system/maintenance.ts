import type { Knex } from "knex";
import type { Logger } from "pino";
import { RateLimitRepository } from "../../core/rate-limit/index.js";
import { tryAdvisoryXactLock } from "../../core/repository/index.js";

/**
 * One retention task. `run` gets a transaction that already holds this
 * task's advisory lock, so only one instance runs it at a time.
 */
export interface MaintenanceJob {
  name: string;
  run(trx: Knex): Promise<number>;
}

/** Stale rate_limits counters (Phase 1 deferral). */
export const rateLimitCleanupJob: MaintenanceJob = {
  name: "rate-limits",
  run: (trx) => new RateLimitRepository(trx).deleteStale(),
};

export type MaintenanceResult = Record<string, number | "skipped" | "failed">;

/**
 * Runs retention jobs on an interval in the worker. Each job runs in its own
 * transaction behind `pg_try_advisory_xact_lock`, so with several worker
 * replicas exactly one does the work and the others skip; a failing job
 * doesn't stop the rest.
 */
export class MaintenanceScheduler {
  private timer: NodeJS.Timeout | null = null;
  private running: Promise<unknown> | null = null;
  /** When the last run finished (metrics). */
  lastRunAt: Date | null = null;

  constructor(
    private readonly db: Knex,
    private readonly jobs: MaintenanceJob[],
    private readonly logger: Logger,
    private readonly intervalMs: number,
  ) {}

  start(): void {
    const tick = () => {
      if (this.running) return;
      this.running = this.runOnce().finally(() => {
        this.running = null;
      });
    };
    tick();
    this.timer = setInterval(tick, this.intervalMs);
  }

  async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    await this.running;
  }

  async runOnce(): Promise<MaintenanceResult> {
    const result: MaintenanceResult = {};
    for (const job of this.jobs) {
      try {
        result[job.name] = await this.db.transaction(async (trx) => {
          const locked = await tryAdvisoryXactLock(
            trx,
            `maintenance:${job.name}`,
            10,
          );
          if (!locked) return "skipped" as const;
          return job.run(trx);
        });
      } catch (err) {
        result[job.name] = "failed";
        this.logger.warn({ err, job: job.name }, "maintenance job failed");
      }
    }
    this.logger.info({ result }, "maintenance run");
    this.lastRunAt = new Date();
    return result;
  }
}
