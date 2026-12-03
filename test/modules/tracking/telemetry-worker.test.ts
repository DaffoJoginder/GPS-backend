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
import { MemoryRealtimeBus } from "../../../src/core/realtime/index.js";
import {
  StreamGroup,
  type StreamMessage,
} from "../../../src/core/redis/index.js";
import {
  createTelemetryWorker,
  type DeviceAlarm,
  type TelemetryWorker,
} from "../../../src/modules/tracking/index.js";
import {
  cleanDb,
  closeTestDb,
  openTestDb,
  testConfig,
} from "../../helpers/db.js";
import {
  seedOrg,
  seedRoute,
  seedSite,
  seedStop,
  seedTrip,
} from "../../helpers/fixtures.js";
import { positionEvent, seedTrackedVehicle } from "../../helpers/tracking.js";
import { flushTestRedis, testKeys, testRedis } from "../../helpers/valkey.js";

const IMEI = "356938035643809";
const OTHER_IMEI = "490154203237518";
const STREAMS = {
  positions: "test.gps.position.v1",
  status: "test.gps.status.v1",
  alarms: "test.gps.alarm.v1",
  lbs: "test.gps.lbs.v1",
};
type Kind = keyof typeof STREAMS;

let db: Knex;
let redis: Redis;
let bus: MemoryRealtimeBus;
let worker: TelemetryWorker;
let orgId: string;
let siteId: string;
let vehicleId: string;
let deviceId: string;
let alarms: DeviceAlarm[];
let located: { lat: number; lng: number; accuracyM: number } | null;
const connections: Redis[] = [];

const config = () => ({
  ...testConfig().telemetry,
  streams: STREAMS,
  group: "test-telemetry",
  consumer: "c1",
  reclaimIdleMs: 1,
  maxDeliveries: 3,
  publishThrottleMs: 0,
});

const ago = (seconds: number) => new Date(Date.now() - seconds * 1000);

function group(kind: Kind, consumer = "c1") {
  return new StreamGroup(redis, {
    stream: STREAMS[kind],
    group: "test-telemetry",
    consumer,
    deadLetterStream: `${STREAMS[kind]}.dead`,
    deadLetterMaxLen: 1000,
  });
}

/** XADDs raw `data` fields and reads them through the group as the worker's loop would. */
async function read(kind: Kind, ...data: string[]): Promise<StreamMessage[]> {
  for (const d of data) await redis.xadd(STREAMS[kind], "*", "data", d);
  return group(kind).readNew(100, 10);
}

async function deliver(kind: Kind, ...events: object[]): Promise<void> {
  const messages = await read(kind, ...events.map((e) => JSON.stringify(e)));
  await worker.handle(kind, messages);
}

const pending = async (kind: Kind) =>
  ((await redis.xpending(STREAMS[kind], "test-telemetry")) as [number])[0];

const live = () =>
  db("vehicle_live_status").where({ vehicle_id: vehicleId }).first();
const positions = () =>
  db("positions").where({ vehicle_id: vehicleId }).orderBy("recorded_at");

beforeAll(async () => {
  db = await openTestDb();
  redis = testRedis();
});
beforeEach(async () => {
  await flushTestRedis(redis);
  for (const kind of Object.keys(STREAMS) as Kind[])
    await group(kind).ensureGroup();
  orgId = await seedOrg(db, "alpha", { timezone: "Asia/Kolkata" });
  siteId = await seedSite(db, orgId, "A");
  ({ vehicleId, deviceId } = await seedTrackedVehicle(db, orgId, IMEI, {
    siteId,
  }));
  bus = new MemoryRealtimeBus();
  alarms = [];
  located = null;
  worker = createTelemetryWorker({
    db,
    connect: () => {
      const c = testRedis();
      connections.push(c);
      return c;
    },
    keys: testKeys,
    publisher: bus,
    config: config(),
    logger: pino({ level: "silent" }),
    alarmSink: {
      async onAlarm(alarm) {
        alarms.push(alarm);
      },
    },
    lbsLocator: { locate: async () => located },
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

describe("positions", () => {
  it("stores the fix, updates live state, publishes to the vehicle's rooms and acks", async () => {
    const at = ago(5);
    await deliver("positions", positionEvent(IMEI, at));

    expect(await positions()).toHaveLength(1);
    const row = await live();
    expect(row).toMatchObject({
      movement_state: "MOVING",
      location_source: "GPS",
    });
    expect(new Date(row.recorded_at).toISOString()).toBe(at.toISOString());
    expect(await pending("positions")).toBe(0);
    const [event] = bus.published;
    expect(event.type).toBe("vehicle.position");
    expect(event.orgId).toBe(orgId);
    expect(event.rooms).toEqual(
      expect.arrayContaining([
        `org:${orgId}`,
        `site:${siteId}`,
        `vehicle:${vehicleId}`,
      ]),
    );
    const status = await db("device_status")
      .where({ device_id: deviceId })
      .first();
    expect(status.online).toBe(true);
  });

  it("never moves live state backwards: an older fix is stored for history only", async () => {
    const newer = ago(10);
    await deliver("positions", positionEvent(IMEI, newer, { lat: 28.62 }));
    await deliver("positions", positionEvent(IMEI, ago(60), { lat: 28.61 }));

    expect(await positions()).toHaveLength(2);
    const row = await live();
    expect(row.lat).toBe(28.62);
    expect(new Date(row.recorded_at).toISOString()).toBe(newer.toISOString());
  });

  it("applies one batch's fixes per vehicle in time order", async () => {
    const t1 = ago(30);
    const t2 = ago(20);
    // Arrive out of order in the same batch.
    await deliver(
      "positions",
      positionEvent(IMEI, t2, { lat: 28.6145 }),
      positionEvent(IMEI, t1, { lat: 28.614 }),
    );
    const row = await live();
    expect(row.lat).toBe(28.6145);
    // Measured t1 → t2 (~55 m), not t2 → t1 and back.
    const [day] = await db("vehicle_daily_distance").where({
      vehicle_id: vehicleId,
    });
    expect(day.distance_m).toBeGreaterThan(50);
    expect(day.distance_m).toBeLessThan(60);
  });

  it("is idempotent: a redelivered message adds no row and no distance", async () => {
    await deliver("positions", positionEvent(IMEI, ago(30)));
    const event = positionEvent(IMEI, ago(20), { lat: 28.615 });
    await deliver("positions", event);
    const before = await db("vehicle_daily_distance")
      .where({ vehicle_id: vehicleId })
      .first();
    await deliver("positions", event);
    const after = await db("vehicle_daily_distance")
      .where({ vehicle_id: vehicleId })
      .first();

    expect(await positions()).toHaveLength(2);
    expect(after.distance_m).toBe(before.distance_m);
  });

  it("replaces a device time too far in the future with the gateway time (clock-skew guard)", async () => {
    const server = ago(2);
    const future = new Date(Date.now() + 3600_000);
    await deliver(
      "positions",
      positionEvent(IMEI, future, { serverTime: server.toISOString() }),
    );
    const [stored] = await positions();
    expect(stored.time_corrected).toBe(true);
    expect(new Date(stored.recorded_at).toISOString()).toBe(
      server.toISOString(),
    );
    expect(new Date(stored.device_time).toISOString()).toBe(
      future.toISOString(),
    );

    // A later, sane fix still moves the vehicle: the bad clock didn't freeze it.
    await deliver("positions", positionEvent(IMEI, ago(1), { lat: 28.6141 }));
    expect((await live()).lat).toBe(28.6141);
  });

  it("trusts the gateway's own clamp flag even though deviceTime already equals serverTime", async () => {
    // The gateway already replaced the device's bogus future time with its own
    // receive time before publishing, so deviceTime and serverTime are nearly
    // equal here: the backend's own skew check alone could never see this.
    const gatewayTime = ago(1);
    const reportedByDevice = new Date(Date.now() + 7200_000);
    await deliver(
      "positions",
      positionEvent(IMEI, gatewayTime, {
        serverTime: gatewayTime.toISOString(),
        deviceTimeClamped: true,
        reportedDeviceTime: reportedByDevice.toISOString(),
      }),
    );
    const [stored] = await positions();
    expect(stored.time_corrected).toBe(true);
    expect(new Date(stored.recorded_at).toISOString()).toBe(
      gatewayTime.toISOString(),
    );
    expect(new Date(stored.device_time).toISOString()).toBe(
      reportedByDevice.toISOString(),
    );
  });

  it("stores historical (device-buffered) fixes without touching live state", async () => {
    await deliver(
      "positions",
      positionEvent(IMEI, ago(3600), { isHistorical: true }),
    );
    expect(await positions()).toHaveLength(1);
    expect(await live()).toBeUndefined();
    expect(bus.published).toHaveLength(0);
  });

  it("applies backlog to live state but doesn't push it, and never stores OFFLINE", async () => {
    await deliver(
      "positions",
      positionEvent(IMEI, ago(900), { speedKmph: 0, ignition: false }),
    );
    expect((await live()).movement_state).toBe("STOPPED");
    expect(bus.published).toHaveLength(0);
  });

  it("drops noise: invalid fixes and impossible jumps", async () => {
    await deliver("positions", positionEvent(IMEI, ago(60)));
    await deliver(
      "positions",
      positionEvent(IMEI, ago(50), { gpsValid: false, lat: 10 }),
      positionEvent(IMEI, ago(40), { lat: 29.6139 }), // ~111 km in 20 s
    );
    expect(await positions()).toHaveLength(1);
    expect((await live()).lat).toBe(28.6139);
    expect(worker.stats.noise).toBe(2);
    expect(await pending("positions")).toBe(0);
  });

  it("acks and ignores unknown or uninstalled trackers", async () => {
    await deliver("positions", positionEvent("111111111111111", ago(5)));
    expect(await db("positions")).toHaveLength(0);
    expect(worker.stats.unknownDevice).toBe(1);
    expect(await pending("positions")).toBe(0);
  });

  it("keys daily distance by the organisation's local date", async () => {
    // 2026-11-30 19:00Z is 00:30 on 1 December in Asia/Kolkata.
    const base = Date.parse("2026-11-30T19:00:00Z");
    await deliver(
      "positions",
      positionEvent(IMEI, new Date(base), { isHistorical: false }),
      positionEvent(IMEI, new Date(base + 20_000), { lat: 28.615 }),
    );
    const days = await db("vehicle_daily_distance").where({
      vehicle_id: vehicleId,
    });
    expect(days.map((d) => d.day)).toEqual(["2026-12-01"]);
  });
});

describe("trip progress", () => {
  it("marks stops arrived/departed on the running trip and publishes progress", async () => {
    const s1 = await seedStop(db, orgId, siteId, "Gate", {
      latitude: 28.6139,
      longitude: 77.209,
    });
    const s2 = await seedStop(db, orgId, siteId, "Park", {
      latitude: 28.63,
      longitude: 77.22,
    });
    const routeId = await seedRoute(db, orgId, siteId, "R1", [
      [s1, "07:00"],
      [s2, "07:30"],
    ]);
    const tripId = await seedTrip(db, orgId, siteId, routeId, {
      status: "IN_PROGRESS",
      vehicle_id: vehicleId,
      started_at: ago(600),
    });
    await db("trip_stop_events").insert([
      {
        organization_id: orgId,
        trip_id: tripId,
        stop_id: s1,
        sequence: 1,
        scheduled_at: ago(300),
      },
      {
        organization_id: orgId,
        trip_id: tripId,
        stop_id: s2,
        sequence: 2,
        scheduled_at: ago(0),
      },
    ]);

    await deliver("positions", positionEvent(IMEI, ago(60), { speedKmph: 0 }));
    await deliver("positions", positionEvent(IMEI, ago(40), { speedKmph: 0 }));
    await deliver(
      "positions",
      positionEvent(IMEI, ago(20), { lat: 28.6165, speedKmph: 25 }),
    );

    const events = await db("trip_stop_events")
      .where({ trip_id: tripId })
      .orderBy("sequence");
    expect(events[0].status).toBe("DEPARTED");
    expect(events[0].arrived_at).not.toBeNull();
    expect(events[0].delay_seconds).toBeGreaterThan(200);
    expect(events[1].status).toBe("PENDING");
    expect((await live()).trip_id).toBe(tripId);
    const progress = bus.published
      .filter((e) => e.type === "trip.progress")
      .at(-1);
    expect(progress?.data).toMatchObject({
      tripId,
      reached: 1,
      total: 2,
      nextStopName: "Park",
    });
    expect(progress?.rooms).toContain(`route:${routeId}`);

    // Domain events, written in the transaction that updated trip_stop_events.
    const domain = await db("domain_events").orderBy("occurred_at");
    expect(domain.map((e) => e.type)).toEqual([
      "trip.stop.arrived",
      "trip.stop.departed",
    ]);
    expect(domain[0]).toMatchObject({
      organization_id: orgId,
      aggregate_type: "trip",
      aggregate_id: tripId,
    });
    expect(domain[0].payload).toMatchObject({
      tripId,
      routeId,
      siteId,
      vehicleId,
      stopId: s1,
      tripStopId: events[0].id,
      sequence: 1,
      arrivedAt: events[0].arrived_at.toISOString(),
    });
    expect(domain[1].payload).toMatchObject({
      stopId: s1,
      departedAt: events[0].departed_at.toISOString(),
    });
    // Redelivering the same fix (stale by now) emits nothing more.
    await deliver(
      "positions",
      positionEvent(IMEI, ago(20), { lat: 28.6165, speedKmph: 25 }),
    );
    expect(await db("domain_events")).toHaveLength(2);
  });
});

describe("status", () => {
  const status = (online: boolean, at: Date, fields: object = {}) => ({
    v: 1,
    imei: IMEI,
    protocol: "G17",
    online,
    serverTime: at.toISOString(),
    reason: online ? "HEARTBEAT" : "DISCONNECT",
    ...fields,
  });

  it("records online/offline, battery and power, ignoring an older event", async () => {
    await deliver(
      "status",
      status(true, ago(30), { batteryPercent: 80, externalPower: true }),
    );
    await deliver("status", status(false, ago(10)));
    await deliver("status", status(true, ago(20), { batteryPercent: 10 }));

    const row = await db("device_status")
      .where({ device_id: deviceId })
      .first();
    expect(row).toMatchObject({
      online: false,
      battery_percent: 80,
      external_power: true,
    });
    const pushed = bus.published.filter((e) => e.type === "vehicle.status");
    expect(pushed.at(-1)?.data).toMatchObject({
      online: false,
      movementState: "OFFLINE",
    });
  });

  it("a fix after an offline event brings the device back online", async () => {
    await deliver("status", status(false, ago(30)));
    await deliver("positions", positionEvent(IMEI, ago(5)));
    const row = await db("device_status")
      .where({ device_id: deviceId })
      .first();
    expect(row.online).toBe(true);
  });

  it("sweeps silent devices offline", async () => {
    await deliver("positions", positionEvent(IMEI, ago(900)));
    await db("device_status").update({ last_seen_at: ago(900) });
    expect(await worker.sweepOffline()).toBe(1);
    expect((await db("device_status").first()).online).toBe(false);
    expect(bus.published.at(-1)).toMatchObject({
      type: "vehicle.status",
      orgId,
    });
  });
});

describe("alarms", () => {
  const alarm = (at: Date, fields: object = {}) => ({
    v: 1,
    imei: IMEI,
    protocol: "G17",
    deviceTime: at.toISOString(),
    serverTime: at.toISOString(),
    alarmCode: 1,
    alarmName: "sos",
    lat: null,
    lng: null,
    raw: { packetType: "0x16", hex: "" },
    ...fields,
  });

  it("stores an alarm once (a redelivery is a no-op) with the live position as fallback", async () => {
    await deliver("positions", positionEvent(IMEI, ago(30)));
    const event = alarm(ago(10));
    await deliver("alarms", event);
    await deliver("alarms", event);

    const rows = await db("device_alarms");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      vehicle_id: vehicleId,
      alarm_name: "sos",
      lat: 28.6139,
    });
    expect(alarms).toHaveLength(1);
    expect(await pending("alarms")).toBe(0);
  });
});

describe("LBS", () => {
  const scan = (at: Date) => ({
    v: 1,
    imei: IMEI,
    protocol: "ZHONGXUN",
    deviceTime: at.toISOString(),
    serverTime: at.toISOString(),
    isHistorical: false,
    radio: "gsm",
    mcc: 404,
    mnc: 10,
    cells: [{ lac: 1, cid: 2, signal: -70 }],
    wifi: [],
    raw: { packetType: "0x17", hex: "" },
  });

  it("never overwrites a fresher GPS fix, but fills in after it goes stale; GPS wins again", async () => {
    located = { lat: 28.7, lng: 77.3, accuracyM: 800 };
    await deliver("positions", positionEvent(IMEI, ago(700)));
    await deliver("lbs", scan(ago(650))); // 50 s after the GPS fix: ignored for live
    expect((await live()).location_source).toBe("GPS");

    await deliver("lbs", scan(ago(60))); // 640 s after it: GPS is stale
    let row = await live();
    expect(row).toMatchObject({
      location_source: "LBS",
      lat: 28.7,
      accuracy_m: 800,
    });

    await deliver("positions", positionEvent(IMEI, ago(70), { lat: 28.62 }));
    row = await live();
    expect(row).toMatchObject({ location_source: "GPS", lat: 28.62 });
    const lbs = await db("positions").where({ source: "LBS" });
    expect(lbs).toHaveLength(2);
    expect(await pending("lbs")).toBe(0);
  });

  it("only marks the device seen when no locator answers", async () => {
    await deliver("lbs", scan(ago(5)));
    expect(await db("positions")).toHaveLength(0);
    expect(
      await db("device_status").where({ device_id: deviceId }).first(),
    ).toBeDefined();
  });
});

describe("delivery", () => {
  it("dead-letters malformed messages at once", async () => {
    await worker.handle(
      "positions",
      await read("positions", "{not json", JSON.stringify({ v: 1 })),
    );
    const dead = await redis.xrange(`${STREAMS.positions}.dead`, "-", "+");
    expect(dead).toHaveLength(2);
    expect(dead[0][1]).toEqual(
      expect.arrayContaining(["reason", "unparseable JSON"]),
    );
    expect(await pending("positions")).toBe(0);
  });

  it("reclaims a message another consumer left pending, then processes it", async () => {
    await redis.xadd(
      STREAMS.positions,
      "*",
      "data",
      JSON.stringify(positionEvent(IMEI, ago(5))),
    );
    await group("positions", "crashed").readNew(10, 10); // delivered, never acked
    await new Promise((r) => setTimeout(r, 5));
    await worker.reclaim();
    expect(await positions()).toHaveLength(1);
    expect(await pending("positions")).toBe(0);
  });

  it("dead-letters a message that keeps failing after maxDeliveries", async () => {
    await redis.xadd(
      STREAMS.positions,
      "*",
      "data",
      JSON.stringify(positionEvent(IMEI, ago(5))),
    );
    for (let i = 0; i < 3; i += 1) {
      await group("positions", `crashed-${i}`).readNew(10, 10);
      await redis.xclaim(
        STREAMS.positions,
        "test-telemetry",
        `crashed-${i + 1}`,
        0,
        "0-0",
      );
    }
    // Delivered 3 times (maxDeliveries): the next reclaim gives up on it.
    const [[id]] = (await redis.xpending(
      STREAMS.positions,
      "test-telemetry",
      "-",
      "+",
      10,
    )) as [string][];
    await redis.xclaim(STREAMS.positions, "test-telemetry", "x", 0, id);
    await redis.xclaim(STREAMS.positions, "test-telemetry", "x", 0, id);
    await new Promise((r) => setTimeout(r, 5));
    await worker.reclaim();
    expect(await redis.xlen(`${STREAMS.positions}.dead`)).toBe(1);
    expect(await pending("positions")).toBe(0);
    expect(await positions()).toHaveLength(0);
  });

  it("leaves a batch pending when Postgres fails, and retries it later", async () => {
    const messages = await read(
      "positions",
      JSON.stringify(positionEvent(IMEI, ago(5))),
    );
    await db.raw("ALTER TABLE positions RENAME TO positions_away");
    try {
      await worker.handle("positions", messages);
    } finally {
      await db.raw("ALTER TABLE positions_away RENAME TO positions");
    }
    expect(await pending("positions")).toBe(1);
    expect(worker.stats.stored).toBe(0);
    // Recovered: the next successful batch resets the failure count, then reclaim retries.
    await deliver("positions", positionEvent(OTHER_IMEI, ago(5)));
    await new Promise((r) => setTimeout(r, 5));
    await worker.reclaim();
    expect(await positions()).toHaveLength(1);
    expect(await pending("positions")).toBe(0);
  });
});

describe("per-stream failure handling", () => {
  const status = (at: Date) => ({
    v: 1,
    imei: IMEI,
    protocol: "G17",
    online: true,
    serverTime: at.toISOString(),
    reason: "HEARTBEAT",
  });

  /** Fails one positions batch (Postgres table away), leaving it pending. */
  async function failPositions(): Promise<void> {
    const messages = await read(
      "positions",
      JSON.stringify(positionEvent(IMEI, ago(5))),
    );
    await db.raw("ALTER TABLE positions RENAME TO positions_away");
    try {
      await worker.handle("positions", messages);
    } finally {
      await db.raw("ALTER TABLE positions_away RENAME TO positions");
    }
    expect(await pending("positions")).toBe(1);
  }

  /** Leaves a status message pending on a consumer that "crashed". */
  async function strandStatus(): Promise<void> {
    await redis.xadd(
      STREAMS.status,
      "*",
      "data",
      JSON.stringify(status(ago(5))),
    );
    await group("status", "crashed").readNew(10, 10);
  }

  it("a failing positions stream doesn't pause reclaiming the other streams", async () => {
    await failPositions();
    await strandStatus();
    await new Promise((r) => setTimeout(r, 5));

    await worker.reclaim();

    expect(await pending("status")).toBe(0);
    expect(worker.stats.statuses).toBe(1);
    // The failing stream itself is still backing off.
    expect(await pending("positions")).toBe(1);
  });

  it("a healthy batch on another stream doesn't reset the failing stream's backoff", async () => {
    await failPositions();
    await deliver("status", status(ago(5)));
    await new Promise((r) => setTimeout(r, 5));

    await worker.reclaim();

    expect(await pending("positions")).toBe(1);
    expect(await positions()).toHaveLength(0);
  });
});
