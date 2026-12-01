import type { Knex } from "knex";
import type { Redis } from "ioredis";
import pino from "pino";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";
import {
  DomainEventDispatcher,
  SubscriberRegistry,
  domainEvent,
  outboxEventPublisher,
} from "../src/core/events/index.js";
import { MemoryRealtimeBus } from "../src/core/realtime/index.js";
import {
  createTelemetryWorker,
  type TelemetryWorker,
} from "../src/modules/tracking/index.js";
import { createWorkerMetrics } from "../src/worker-metrics.js";
import { cleanDb, closeTestDb, openTestDb, testConfig } from "./helpers/db.js";
import { seedOrg } from "./helpers/fixtures.js";
import { flushTestRedis, testKeys, testRedis } from "./helpers/valkey.js";

const STREAMS = {
  positions: "test.metrics.position.v1",
  status: "test.metrics.status.v1",
  alarms: "test.metrics.alarm.v1",
  lbs: "test.metrics.lbs.v1",
};

let db: Knex;
let redis: Redis;
let worker: TelemetryWorker;
let orgId: string;
const connections: Redis[] = [];

beforeAll(async () => {
  db = await openTestDb();
  redis = testRedis();
});
beforeEach(async () => {
  await flushTestRedis(redis);
  orgId = await seedOrg(db, "alpha");
  worker = createTelemetryWorker({
    db,
    connect: () => {
      const c = testRedis();
      connections.push(c);
      return c;
    },
    keys: testKeys,
    publisher: new MemoryRealtimeBus(),
    config: {
      ...testConfig().telemetry,
      streams: STREAMS,
      group: "test-metrics",
      consumer: "c1",
    },
    logger: pino({ level: "silent" }),
  });
});
afterEach(async () => {
  await worker.stop();
  for (const c of connections.splice(0)) c.disconnect();
  await cleanDb(db);
});
afterAll(async () => {
  await flushTestRedis(redis);
  redis.disconnect();
  await closeTestDb(db);
});

describe("worker metrics", () => {
  it("reports stream lag/pending, dead letters, domain-event backlog, outbox, export queue and last runs", async () => {
    // Stream state: a group with one undelivered and one pending entry, and a dead letter.
    await redis.xgroup(
      "CREATE",
      STREAMS.positions,
      "test-metrics",
      "0",
      "MKSTREAM",
    );
    await redis.xadd(STREAMS.positions, "*", "data", "{}");
    await redis.xreadgroup(
      "GROUP",
      "test-metrics",
      "c1",
      "COUNT",
      1,
      "STREAMS",
      STREAMS.positions,
      ">",
    );
    await redis.xadd(STREAMS.positions, "*", "data", "{}");
    await redis.xadd(`${STREAMS.positions}.dead`, "*", "data", "{}");

    // Domain events: one dead delivery, one event not fanned out yet.
    const event = () =>
      domainEvent("trip.missed", {
        orgId,
        aggregateId: crypto.randomUUID(),
        occurredAt: new Date(),
        payload: {
          tripId: crypto.randomUUID(),
          routeId: crypto.randomUUID(),
          siteId: crypto.randomUUID(),
          vehicleId: null,
          tripDate: "2026-12-01",
          plannedStart: new Date().toISOString(),
          markedAt: new Date().toISOString(),
        },
      });
    await db.transaction((trx) => outboxEventPublisher.publish(trx, event()));
    const dispatcher = new DomainEventDispatcher(
      db,
      new SubscriberRegistry().register({
        name: "always-fails",
        eventTypes: ["trip.missed"],
        handle: async () => {
          throw new Error("no");
        },
      }),
      pino({ level: "silent" }),
      { intervalMs: 1000, batchSize: 10, maxAttempts: 1 },
    );
    await dispatcher.runOnce();
    await db.transaction((trx) => outboxEventPublisher.publish(trx, event()));

    const registry = createWorkerMetrics({
      db,
      telemetry: worker,
      dispatcher,
      jobs: { maintenance: () => new Date("2026-12-01T00:00:00Z") },
      delivery: { stats: { sent: 4, failed: 1 } },
      exports: null,
    });
    const text = await registry.expose();
    const labels = `group="test-metrics",stream="${STREAMS.positions}"`;
    expect(text).toContain(`bustrack_stream_pending_messages{${labels}} 1`);
    expect(text).toContain(
      `bustrack_stream_consumer_lag_messages{${labels}} 1`,
    );
    expect(text).toContain(
      `bustrack_stream_dead_letter_messages{stream="${STREAMS.positions}"} 1`,
    );
    // Streams that don't exist yet report zeros instead of failing the scrape.
    expect(text).toContain(
      `bustrack_stream_pending_messages{group="test-metrics",stream="${STREAMS.status}"} 0`,
    );
    expect(text).toContain("bustrack_domain_events_unfanned 1");
    expect(text).toContain(
      'bustrack_domain_event_deliveries_dead{subscriber="always-fails"} 1',
    );
    expect(text).toContain(
      'bustrack_domain_event_dispatch_total{result="dead"} 1',
    );
    expect(text).toContain(
      'bustrack_notification_outbox_messages{status="pending"} 0',
    );
    expect(text).toContain(
      'bustrack_report_export_queue_jobs{status="queued"} 0',
    );
    expect(text).toContain(
      'bustrack_job_last_run_timestamp_seconds{job="maintenance"} 1796083200',
    );
    expect(text).toMatch(
      /bustrack_job_last_run_timestamp_seconds\{job="domain-events"\} \d+/,
    );
    expect(text).toContain(
      'bustrack_worker_loop_events_total{loop="notification-delivery",result="sent"} 4',
    );
    expect(text).toContain("bustrack_metrics_collector_errors_total 0");
  });
});
