import { Readable } from "node:stream";
import type { Logger } from "pino";
import type { FileStorage } from "../../core/storage/index.js";
import { MessageKey } from "../../i18n/message-keys.js";
import { csvHeader, csvLine } from "./csv.js";
import { findReport } from "./report.catalogue.js";
import type { ExportJob } from "./report.model.js";
import {
  formatRow,
  type ReportRepos,
  type ReportService,
} from "./report.service.js";

/** Rows read per query while writing a file. */
const PAGE_ROWS = 1000;
/** How long a claimed job is ours before another worker may take it over. */
const LEASE_SECONDS = 10 * 60;
/** Attempts (crash, storage error) before a job is FAILED. */
const MAX_ATTEMPTS = 3;
const RETRY_DELAY_SECONDS = 30;

export interface ExportWorkerOptions {
  intervalMs: number;
  maxRows: number;
  retentionDays: number;
}

export interface ExportStats {
  completed: number;
  failed: number;
  retried: number;
}

/** A failure that retrying can't fix; the job fails with this message key. */
class ExportRefused extends Error {
  constructor(readonly key: string) {
    super(key);
  }
}

/**
 * Runs queued report exports in the worker process (the old code ran them
 * with setImmediate inside the API request's process, so a restart lost
 * them). Jobs are claimed with FOR UPDATE SKIP LOCKED and a lease, so any
 * number of workers can run; a crashed worker's job is taken over once its
 * lease ends. Rows are read a page at a time and streamed to storage.
 */
export class ExportWorker {
  readonly stats: ExportStats = { completed: 0, failed: 0, retried: 0 };
  private timer: NodeJS.Timeout | null = null;
  private running: Promise<unknown> | null = null;

  constructor(
    private readonly repos: ReportRepos,
    private readonly reports: ReportService,
    private readonly storage: FileStorage,
    private readonly logger: Logger,
    private readonly options: ExportWorkerOptions,
  ) {}

  start(): void {
    this.timer = setInterval(() => {
      if (this.running) return;
      this.running = this.drain()
        .catch((err: unknown) =>
          this.logger.warn({ err }, "report export poll failed"),
        )
        .finally(() => {
          this.running = null;
        });
    }, this.options.intervalMs);
  }

  async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    await this.running;
  }

  /** Runs due jobs until none is left; returns how many it took. */
  async drain(): Promise<number> {
    let taken = 0;
    for (;;) {
      const job = await this.repos.jobs.claim(LEASE_SECONDS);
      if (!job) return taken;
      taken += 1;
      await this.run(job);
    }
  }

  async run(job: ExportJob): Promise<void> {
    const key = `exports/${job.organization_id}/${job.id}.csv`;
    try {
      const def = findReport(job.report_code);
      if (!def) throw new ExportRefused(MessageKey.REPORT_EXPORT_FAILED);
      const ctx = await this.reports.jobContext(job);
      const total = await this.repos.reports.count(def.code, ctx);
      if (total > this.options.maxRows) {
        throw new ExportRefused(MessageKey.REPORT_EXPORT_TOO_MANY_ROWS);
      }
      const repos = this.repos;
      async function* lines() {
        yield csvHeader(def!.columns);
        for (let offset = 0; offset < total; offset += PAGE_ROWS) {
          const rows = await repos.reports.page(
            def!.code,
            ctx,
            PAGE_ROWS,
            offset,
          );
          if (rows.length === 0) break;
          yield rows
            .map((row) => csvLine(def!.columns, formatRow(def!, row)))
            .join("");
        }
      }
      const { sizeBytes } = await this.storage.write(
        key,
        Readable.from(lines()),
      );
      await this.repos.jobs.complete(job.id, {
        row_count: total,
        size_bytes: sizeBytes,
        storage_key: key,
        expires_at: new Date(
          Date.now() + this.options.retentionDays * 86_400_000,
        ),
      });
      this.stats.completed += 1;
      this.logger.info(
        { jobId: job.id, report: job.report_code, rows: total },
        "report export completed",
      );
    } catch (err) {
      await this.storage.delete(key).catch(() => undefined);
      if (err instanceof ExportRefused || job.attempts >= MAX_ATTEMPTS) {
        await this.repos.jobs.fail(
          job.id,
          err instanceof ExportRefused
            ? err.key
            : MessageKey.REPORT_EXPORT_FAILED,
        );
        this.stats.failed += 1;
        this.logger.warn(
          {
            jobId: job.id,
            reason:
              err instanceof ExportRefused ? err.key : (err as Error).name,
          },
          "report export failed",
        );
      } else {
        await this.repos.jobs.retryLater(job.id, RETRY_DELAY_SECONDS);
        this.stats.retried += 1;
        this.logger.warn(
          { jobId: job.id, err },
          "report export will be retried",
        );
      }
    }
  }
}
