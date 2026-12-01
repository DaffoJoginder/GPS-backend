import type { Knex } from "knex";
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
  DomainEventRepository,
  SubscriberRegistry,
  domainEvent,
  domainEventRetentionJob,
  eventBackoffSeconds,
  outboxEventPublisher,
  type DomainEvent,
  type EventSubscriber,
  type StoredDomainEvent,
} from "../../../src/core/events/index.js";
import { cleanDb, closeTestDb, openTestDb } from "../../helpers/db.js";
import { seedOrg } from "../../helpers/fixtures.js";

let db: Knex;
let orgId: string;
const logger = pino({ level: "silent" });

beforeAll(async () => {
  db = await openTestDb();
});
beforeEach(async () => {
  orgId = await seedOrg(db, "alpha");
});
afterEach(() => cleanDb(db));
afterAll(() => closeTestDb(db));

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function started(tripId = crypto.randomUUID()): DomainEvent {
  return domainEvent("trip.started", {
    orgId,
    aggregateId: tripId,
    occurredAt: new Date(),
    payload: {
      tripId,
      routeId: crypto.randomUUID(),
      siteId: crypto.randomUUID(),
      vehicleId: null,
      tripDate: "2026-12-01",
      startedAt: new Date().toISOString(),
      startedBy: null,
    },
  });
}

async function publish(...events: DomainEvent[]): Promise<void> {
  await db.transaction(async (trx) => {
    for (const e of events) await outboxEventPublisher.publish(trx, e);
  });
}

/** A subscriber that records each call; `fail(event, attempt)` decides whether it throws. */
function recorder(
  name: string,
  opts: {
    types?: EventSubscriber["eventTypes"];
    fail?: (event: StoredDomainEvent, attempt: number) => boolean;
    delayMs?: number;
  } = {},
) {
  const calls: string[] = [];
  const effects = new Set<string>();
  const subscriber: EventSubscriber = {
    name,
    eventTypes: opts.types ?? ["trip.started", "trip.ended"],
    async handle(event, ctx) {
      calls.push(event.id);
      if (opts.delayMs) await sleep(opts.delayMs);
      // Idempotent effect: keyed by event id.
      effects.add(event.id);
      if (opts.fail?.(event, ctx.attempt)) throw new Error("boom");
    },
  };
  return { subscriber, calls, effects };
}

function dispatcher(registry: SubscriberRegistry, maxAttempts = 3) {
  return new DomainEventDispatcher(db, registry, logger, {
    intervalMs: 1000,
    batchSize: 50,
    maxAttempts,
  });
}

const deliveries = () =>
  db("domain_event_deliveries").orderBy(["subscriber", "created_at"]);

describe("publishing", () => {
  it("writes in the caller's transaction: a rollback emits nothing", async () => {
    await expect(
      db.transaction(async (trx) => {
        await outboxEventPublisher.publish(trx, started());
        throw new Error("rolled back");
      }),
    ).rejects.toThrow("rolled back");
    expect(await db("domain_events")).toHaveLength(0);

    const event = started();
    await publish(event);
    const [row] = await db("domain_events");
    expect(row).toMatchObject({
      organization_id: orgId,
      type: "trip.started",
      version: 1,
      aggregate_type: "trip",
      aggregate_id: event.aggregateId,
      fanned_out_at: null,
    });
    expect(row.payload).toEqual(event.payload);
  });

  it("refuses an event without an organisation", async () => {
    await expect(
      publish({ ...started(), orgId: "" } as DomainEvent),
    ).rejects.toThrow(/orgId/);
  });

  it("validates subscriber registration", () => {
    const registry = new SubscriberRegistry();
    registry.register(recorder("a").subscriber);
    expect(() => registry.register(recorder("a").subscriber)).toThrow(
      /already/,
    );
    expect(() => registry.register(recorder("Bad Name").subscriber)).toThrow(
      /invalid/,
    );
    expect(() =>
      registry.register(recorder("empty", { types: [] }).subscriber),
    ).toThrow(/no event types/);
  });
});

describe("dispatching", () => {
  it("fans out to the subscribers of each type and delivers once", async () => {
    const trips = recorder("trips");
    const alerts = recorder("alerts", { types: ["alert.raised"] });
    const registry = new SubscriberRegistry()
      .register(trips.subscriber)
      .register(alerts.subscriber);
    await publish(started(), started());

    const d = dispatcher(registry);
    expect(await d.runOnce()).toEqual({ fannedOut: 2, claimed: 2 });
    expect(trips.calls).toHaveLength(2);
    expect(alerts.calls).toHaveLength(0);
    const rows = await deliveries();
    expect(rows.map((r) => [r.subscriber, r.status, r.attempts])).toEqual([
      ["trips", "DONE", 1],
      ["trips", "DONE", 1],
    ]);
    expect(
      (await db("domain_events")).every((e) => e.fanned_out_at !== null),
    ).toBe(true);
    // Nothing left: another poll runs nothing.
    expect(await d.runOnce()).toEqual({ fannedOut: 0, claimed: 0 });
    expect(trips.calls).toHaveLength(2);
    expect(d.stats).toMatchObject({ delivered: 2, retried: 0, dead: 0 });
  });

  it("is at least once: a failed run is retried after a backoff, and an idempotent subscriber applies it once", async () => {
    const sub = recorder("trips", { fail: (_e, attempt) => attempt === 1 });
    const d = dispatcher(new SubscriberRegistry().register(sub.subscriber));
    const event = started();
    await publish(event);

    await d.runOnce();
    let [row] = await deliveries();
    expect(row).toMatchObject({
      status: "PENDING",
      attempts: 1,
      last_error: "handler.Error",
    });
    // Backoff: not due yet (5 s after the first attempt).
    const delay = (new Date(row.next_attempt_at).getTime() - Date.now()) / 1000;
    expect(delay).toBeGreaterThan(3);
    expect(delay).toBeLessThanOrEqual(eventBackoffSeconds(1));
    expect((await d.runOnce()).claimed).toBe(0);

    await db("domain_event_deliveries").update({ next_attempt_at: new Date() });
    await d.runOnce();
    [row] = await deliveries();
    expect(row).toMatchObject({
      status: "DONE",
      attempts: 2,
      last_error: null,
    });
    // Delivered twice (the first run's effect happened before it threw) …
    expect(sub.calls).toEqual([row.event_id, row.event_id]);
    // … but the idempotent subscriber holds one effect.
    expect([...sub.effects]).toEqual([row.event_id]);
  });

  it("marks a delivery DEAD after max attempts, with backoff growing", async () => {
    const sub = recorder("trips", { fail: () => true });
    const d = dispatcher(new SubscriberRegistry().register(sub.subscriber), 3);
    await publish(started());
    for (let i = 0; i < 3; i += 1) {
      await db("domain_event_deliveries").update({
        next_attempt_at: new Date(Date.now() - 1000),
      });
      await d.runOnce();
    }
    const [row] = await deliveries();
    expect(row).toMatchObject({ status: "DEAD", attempts: 3 });
    expect(d.stats).toMatchObject({ retried: 2, dead: 1, delivered: 0 });
    // DEAD is never claimed again.
    await db("domain_event_deliveries").update({
      next_attempt_at: new Date(Date.now() - 1000),
    });
    await d.runOnce();
    expect(sub.calls).toHaveLength(3);
    expect(eventBackoffSeconds(1)).toBe(5);
    expect(eventBackoffSeconds(3)).toBe(20);
    expect(eventBackoffSeconds(20)).toBe(900);
  });

  it("takes over a delivery whose lease expired, and the stale holder's completion is rolled back", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const calls: number[] = [];
    const registry = new SubscriberRegistry().register({
      name: "slow",
      eventTypes: ["trip.started"],
      async handle(_event, ctx) {
        calls.push(ctx.attempt);
        if (ctx.attempt === 1) await gate;
      },
    });
    await publish(started());
    const first = dispatcher(registry);
    const second = dispatcher(registry);
    const running = first.runOnce();
    while (calls.length === 0) await sleep(10);
    // The first holder stalls past its lease; another dispatcher takes over.
    await db("domain_event_deliveries").update({
      locked_until: new Date(Date.now() - 1000),
    });
    await second.runOnce();
    release();
    await running;
    expect(calls).toEqual([1, 2]);
    expect(first.stats.leaseLost).toBe(1);
    expect(second.stats.delivered).toBe(1);
    const [row] = await deliveries();
    expect(row).toMatchObject({ status: "DONE", attempts: 2 });
  });

  it("never runs a subscriber twice for one event when two dispatchers race", async () => {
    const sub = recorder("trips", { delayMs: 15 });
    const registry = new SubscriberRegistry().register(sub.subscriber);
    await publish(...Array.from({ length: 30 }, () => started()));
    const a = new DomainEventDispatcher(db, registry, logger, {
      intervalMs: 1000,
      batchSize: 7,
      maxAttempts: 3,
    });
    const b = new DomainEventDispatcher(db, registry, logger, {
      intervalMs: 1000,
      batchSize: 7,
      maxAttempts: 3,
    });
    for (let i = 0; i < 8; i += 1) {
      await Promise.all([a.runOnce(), b.runOnce()]);
    }
    expect(sub.calls).toHaveLength(30);
    expect(new Set(sub.calls).size).toBe(30);
    expect(a.stats.delivered).toBeGreaterThan(0);
    expect(b.stats.delivered).toBeGreaterThan(0);
    expect(a.stats.delivered + b.stats.delivered).toBe(30);
    expect(
      (await deliveries()).every(
        (r) => r.status === "DONE" && r.attempts === 1,
      ),
    ).toBe(true);
  });

  it("commits a subscriber's database writes with the delivery, or not at all", async () => {
    await db.raw(
      "CREATE TABLE IF NOT EXISTS test_event_effects (event_id uuid PRIMARY KEY)",
    );
    try {
      let fail = true;
      const registry = new SubscriberRegistry().register({
        name: "writer",
        eventTypes: ["trip.started"],
        async handle(event, ctx) {
          await ctx.trx.raw(
            "INSERT INTO test_event_effects VALUES (?) ON CONFLICT DO NOTHING",
            [event.id],
          );
          if (fail) throw new Error("after the write");
        },
      });
      const d = dispatcher(registry);
      await publish(started());
      await d.runOnce();
      expect(await db("test_event_effects")).toHaveLength(0);
      fail = false;
      await db("domain_event_deliveries").update({
        next_attempt_at: new Date(),
      });
      await d.runOnce();
      expect(await db("test_event_effects")).toHaveLength(1);
    } finally {
      await db.raw("DROP TABLE IF EXISTS test_event_effects");
    }
  });

  it("start/stop drains the backlog in the background", async () => {
    const sub = recorder("trips");
    const d = new DomainEventDispatcher(
      db,
      new SubscriberRegistry().register(sub.subscriber),
      logger,
      { intervalMs: 50, batchSize: 2, maxAttempts: 3 },
    );
    await publish(started(), started(), started());
    d.start();
    for (let i = 0; i < 50 && sub.calls.length < 3; i += 1) await sleep(20);
    await d.stop();
    expect(sub.calls).toHaveLength(3);
    expect(d.lastRunAt).toBeInstanceOf(Date);
  });
});

describe("retention", () => {
  it("purges old events whose deliveries are all done; keeps dead, pending and recent ones", async () => {
    const registry = new SubscriberRegistry()
      .register(recorder("ok").subscriber)
      .register(recorder("dead", { fail: () => true }).subscriber);
    await publish(started(), started());
    const d = dispatcher(registry, 1);
    await d.runOnce();
    // ok → DONE for both; dead → DEAD for both. Make one event fully done.
    const [first, second] = await db("domain_events").orderBy("created_at");
    await db("domain_event_deliveries")
      .where({ event_id: first.id, subscriber: "dead" })
      .update({ status: "DONE" });
    // An unrouted old event (no subscribers) and a recent done one.
    const lonely = domainEvent("alert.raised", {
      orgId,
      aggregateId: crypto.randomUUID(),
      occurredAt: new Date(),
      payload: {
        alertId: crypto.randomUUID(),
        alertType: "SOS",
        severity: "CRITICAL",
        siteId: null,
        vehicleId: crypto.randomUUID(),
        tripId: null,
        routeId: null,
        source: "FIELD",
        triggeredAt: new Date().toISOString(),
      },
    });
    await publish(lonely);
    await d.runOnce();
    await db("domain_events").update({
      created_at: db.raw("now() - interval '10 days'"),
    });
    await publish(started());
    await d.runOnce();

    const removed = await db.transaction((trx) =>
      domainEventRetentionJob(7).run(trx),
    );
    expect(removed).toBe(2); // `first` and the unrouted one
    const left = await db("domain_events").select("id");
    expect(left.map((r) => r.id)).toContain(second.id);
    expect(left).toHaveLength(2);
    expect(
      await db("domain_event_deliveries").where({ event_id: first.id }),
    ).toHaveLength(0);
  });

  it("reports backlog and dead counts", async () => {
    const registry = new SubscriberRegistry().register(
      recorder("dead", { fail: () => true }).subscriber,
    );
    await publish(started(), started());
    const repo = new DomainEventRepository(db);
    expect(await repo.backlog()).toMatchObject({ unfanned: 2 });
    await dispatcher(registry, 1).runOnce();
    await publish(started());
    const backlog = await repo.backlog();
    expect(backlog).toMatchObject({
      unfanned: 1,
      pending: {},
      dead: { dead: 2 },
    });
    expect(backlog.oldestPendingSeconds).toBeGreaterThanOrEqual(0);
  });
});
