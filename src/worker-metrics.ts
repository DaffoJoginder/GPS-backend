// The worker's Prometheus metrics (WORKER_METRICS_PORT). Composition root:
// it reads each module's state through the module's index.ts. Gauges are
// refreshed from Postgres / Valkey on every scrape, so several worker
// replicas report the same shared backlog (aggregate with max(), not sum()).
import type { Knex } from "knex";
import {
  createMetricsRegistry,
  type MetricsRegistry,
} from "./core/metrics/index.js";
import {
  DomainEventRepository,
  type DomainEventDispatcher,
} from "./core/events/index.js";
import { notificationOutboxBacklog } from "./modules/notification/index.js";
import { exportQueueDepth } from "./modules/report/index.js";

/** A loop's running totals; every numeric field is reported. */
type Stats = object;

function numeric(stats: Stats | undefined): [string, number][] {
  return Object.entries(stats ?? {}).filter(
    (entry): entry is [string, number] => typeof entry[1] === "number",
  );
}

/** What the worker exposes; each piece is optional (disabled loops). */
export interface WorkerMetricsSources {
  db: Knex;
  telemetry?: {
    stats: Stats;
    streamStats(): Promise<
      {
        stream: string;
        group: string;
        pending: number;
        lag: number | null;
        deadLetters: number;
      }[]
    >;
  };
  dispatcher?: Pick<DomainEventDispatcher, "stats" | "lastRunAt"> | null;
  /** Loops whose last finished run is reported (maintenance, alert sweep …). */
  jobs?: Record<string, () => Date | null>;
  delivery?: { stats: Stats } | null;
  exports?: { stats: Stats } | null;
}

export function createWorkerMetrics(
  sources: WorkerMetricsSources,
): MetricsRegistry {
  const registry = createMetricsRegistry();
  const { db } = sources;

  const streamPending = registry.gauge(
    "bustrack_stream_pending_messages",
    "Messages delivered to the consumer group but not acknowledged.",
  );
  const streamLag = registry.gauge(
    "bustrack_stream_consumer_lag_messages",
    "Stream entries not yet delivered to the consumer group.",
  );
  const deadLetters = registry.gauge(
    "bustrack_stream_dead_letter_messages",
    "Entries in the stream's dead-letter stream (<stream>.dead).",
  );
  const telemetry = registry.counter(
    "bustrack_telemetry_events_total",
    "Telemetry worker outcomes since this replica started, by kind.",
  );
  if (sources.telemetry) {
    const worker = sources.telemetry;
    registry.collect(async () => {
      for (const s of await worker.streamStats()) {
        const labels = { stream: s.stream, group: s.group };
        streamPending.set(labels, s.pending);
        if (s.lag !== null) streamLag.set(labels, s.lag);
        deadLetters.set({ stream: s.stream }, s.deadLetters);
      }
      for (const [kind, value] of numeric(worker.stats)) {
        telemetry.setTotal({ kind }, value);
      }
    });
  }

  const eventsUnfanned = registry.gauge(
    "bustrack_domain_events_unfanned",
    "Domain events not yet fanned out to subscribers.",
  );
  const eventsPending = registry.gauge(
    "bustrack_domain_event_deliveries_pending",
    "Domain-event deliveries waiting or in progress, by subscriber.",
  );
  const eventsDead = registry.gauge(
    "bustrack_domain_event_deliveries_dead",
    "Domain-event deliveries out of attempts (DEAD), by subscriber.",
  );
  const eventsOldest = registry.gauge(
    "bustrack_domain_events_oldest_pending_seconds",
    "Age of the oldest undelivered domain event or delivery.",
  );
  const dispatched = registry.counter(
    "bustrack_domain_event_dispatch_total",
    "Dispatcher outcomes since this replica started, by result.",
  );
  registry.collect(async () => {
    const backlog = await new DomainEventRepository(db).backlog();
    eventsUnfanned.set({}, backlog.unfanned);
    eventsPending.reset();
    eventsDead.reset();
    for (const [subscriber, n] of Object.entries(backlog.pending)) {
      eventsPending.set({ subscriber }, n);
    }
    for (const [subscriber, n] of Object.entries(backlog.dead)) {
      eventsDead.set({ subscriber }, n);
    }
    eventsOldest.set({}, backlog.oldestPendingSeconds);
    for (const [result, n] of numeric(sources.dispatcher?.stats)) {
      dispatched.setTotal({ result }, n);
    }
  });

  const outbox = registry.gauge(
    "bustrack_notification_outbox_messages",
    "Notification deliveries (SMS/email/push) by status: pending, sending, failed.",
  );
  const outboxOldest = registry.gauge(
    "bustrack_notification_outbox_oldest_pending_seconds",
    "Age of the oldest unsent notification delivery.",
  );
  registry.collect(async () => {
    const b = await notificationOutboxBacklog(db);
    outbox.set({ status: "pending" }, b.pending);
    outbox.set({ status: "sending" }, b.sending);
    outbox.set({ status: "failed" }, b.failed);
    outboxOldest.set({}, b.oldestPendingSeconds);
  });

  const exportsQueue = registry.gauge(
    "bustrack_report_export_queue_jobs",
    "Report export jobs not finished, by status: queued, running.",
  );
  registry.collect(async () => {
    const q = await exportQueueDepth(db);
    exportsQueue.set({ status: "queued" }, q.queued);
    exportsQueue.set({ status: "running" }, q.running);
  });

  const lastRun = registry.gauge(
    "bustrack_job_last_run_timestamp_seconds",
    "Unix time a background loop last finished a run in this replica.",
  );
  const jobs: Record<string, () => Date | null> = {
    ...(sources.dispatcher
      ? { "domain-events": () => sources.dispatcher!.lastRunAt }
      : {}),
    ...sources.jobs,
  };
  const loops = registry.counter(
    "bustrack_worker_loop_events_total",
    "Delivery and export loop outcomes since this replica started.",
  );
  registry.collect(() => {
    for (const [job, at] of Object.entries(jobs)) {
      const value = at();
      if (value) lastRun.set({ job }, Math.floor(value.getTime() / 1000));
    }
    for (const [loop, source] of [
      ["notification-delivery", sources.delivery],
      ["report-export", sources.exports],
    ] as const) {
      for (const [result, n] of numeric(source?.stats)) {
        loops.setTotal({ loop, result }, n);
      }
    }
  });
  return registry;
}
