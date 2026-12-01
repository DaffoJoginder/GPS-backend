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
  SubscriberRegistry,
  domainEvent,
  outboxEventPublisher,
} from "../../../src/core/events/index.js";
import {
  MemoryRealtimeBus,
  type RealtimeEvent,
} from "../../../src/core/realtime/index.js";
import { createTripRealtimeSubscriber } from "../../../src/modules/tracking/index.js";
import { cleanDb, closeTestDb, openTestDb } from "../../helpers/db.js";
import { seedOrg } from "../../helpers/fixtures.js";

let db: Knex;
let orgId: string;
const ids = {
  trip: crypto.randomUUID(),
  route: crypto.randomUUID(),
  site: crypto.randomUUID(),
  vehicle: crypto.randomUUID(),
};

beforeAll(async () => {
  db = await openTestDb();
});
beforeEach(async () => {
  orgId = await seedOrg(db, "alpha");
});
afterEach(() => cleanDb(db));
afterAll(() => closeTestDb(db));

function tripStarted(occurredAt = new Date()) {
  return domainEvent("trip.started", {
    orgId,
    aggregateId: ids.trip,
    occurredAt,
    payload: {
      tripId: ids.trip,
      routeId: ids.route,
      siteId: ids.site,
      vehicleId: ids.vehicle,
      tripDate: "2026-12-01",
      startedAt: occurredAt.toISOString(),
      startedBy: null,
    },
  });
}

function dispatcherFor(publisher: {
  publish(e: RealtimeEvent): Promise<void>;
}) {
  return new DomainEventDispatcher(
    db,
    new SubscriberRegistry().register(createTripRealtimeSubscriber(publisher)),
    pino({ level: "silent" }),
    { intervalMs: 1000, batchSize: 10, maxAttempts: 3 },
  );
}

describe("trip realtime subscriber", () => {
  it("pushes committed trip events to the org, site, route and vehicle rooms", async () => {
    const bus = new MemoryRealtimeBus();
    const event = tripStarted();
    await db.transaction((trx) => outboxEventPublisher.publish(trx, event));
    await dispatcherFor(bus).runOnce();

    expect(bus.published).toHaveLength(1);
    const [pushed] = bus.published;
    expect(pushed.type).toBe("trip.started");
    expect(pushed.orgId).toBe(orgId);
    expect(pushed.rooms.sort()).toEqual(
      [
        `org:${orgId}`,
        `site:${ids.site}`,
        `route:${ids.route}`,
        `vehicle:${ids.vehicle}`,
      ].sort(),
    );
    const [row] = await db("domain_events");
    expect(pushed.data).toMatchObject({
      tripId: ids.trip,
      eventId: row.id,
      occurredAt: event.occurredAt.toISOString(),
    });
    expect((await db("domain_event_deliveries").first()).subscriber).toBe(
      "tracking.trip-realtime",
    );
  });

  it("completes stale events without a push", async () => {
    const bus = new MemoryRealtimeBus();
    const old = tripStarted(new Date(Date.now() - 3600_000));
    await db.transaction((trx) => outboxEventPublisher.publish(trx, old));
    await dispatcherFor(bus).runOnce();
    expect(bus.published).toHaveLength(0);
    expect((await db("domain_event_deliveries").first()).status).toBe("DONE");
  });

  it("retries when the realtime bus is down", async () => {
    let down = true;
    const bus = new MemoryRealtimeBus();
    const flaky = {
      async publish(e: RealtimeEvent) {
        if (down) throw new Error("valkey down");
        await bus.publish(e);
      },
    };
    await db.transaction((trx) =>
      outboxEventPublisher.publish(trx, tripStarted()),
    );
    const d = dispatcherFor(flaky);
    await d.runOnce();
    expect((await db("domain_event_deliveries").first()).status).toBe(
      "PENDING",
    );
    down = false;
    await db("domain_event_deliveries").update({ next_attempt_at: new Date() });
    await d.runOnce();
    expect(bus.published).toHaveLength(1);
    expect((await db("domain_event_deliveries").first()).status).toBe("DONE");
  });
});
