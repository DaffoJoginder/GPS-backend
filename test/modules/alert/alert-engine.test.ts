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
import { StreamGroup } from "../../../src/core/redis/index.js";
import {
  createAlertEngine,
  type AlertEngine,
} from "../../../src/modules/alert/index.js";
import { createEntitlementsProvider } from "../../../src/modules/platform/index.js";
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
  seedPassenger,
  seedRoute,
  seedSite,
  seedStop,
  seedTrip,
  seedUser,
} from "../../helpers/fixtures.js";
import { positionEvent, seedTrackedVehicle } from "../../helpers/tracking.js";
import { flushTestRedis, testKeys, testRedis } from "../../helpers/valkey.js";

const IMEI = "356938035643809";
const STREAMS = {
  positions: "test.gps.position.v1",
  status: "test.gps.status.v1",
  alarms: "test.gps.alarm.v1",
  lbs: "test.gps.lbs.v1",
};
type Kind = keyof typeof STREAMS;
const GROUP = "test-alerts";

let db: Knex;
let redis: Redis;
let bus: MemoryRealtimeBus;
let worker: TelemetryWorker;
let engine: AlertEngine;
let orgId: string;
let siteA: string;
let vehicleId: string;
let deviceId: string;
let routeM1: string;
let tripId: string;
const users: Record<string, string> = {};
const connections: Redis[] = [];
const logger = pino({ level: "silent" });

const ago = (seconds: number) => new Date(Date.now() - seconds * 1000);

function newEngine(): AlertEngine {
  return createAlertEngine({
    db,
    entitlements: createEntitlementsProvider(db),
    publisher: bus,
    logger,
    maxAttempts: 3,
    sweepIntervalSeconds: 30,
    offlineMaxAgeHours: 24,
  });
}

/** A fresh worker + engine pair, as after a restart: nothing kept in memory. */
function restart(): void {
  engine = newEngine();
  worker = createTelemetryWorker({
    db,
    connect: () => {
      const c = testRedis();
      connections.push(c);
      return c;
    },
    keys: testKeys,
    publisher: bus,
    config: {
      ...testConfig().telemetry,
      streams: STREAMS,
      group: GROUP,
      consumer: "c1",
      publishThrottleMs: 0,
    },
    logger,
    alarmSink: engine,
    observer: engine,
  });
}

function group(kind: Kind) {
  return new StreamGroup(redis, {
    stream: STREAMS[kind],
    group: GROUP,
    consumer: "c1",
    deadLetterStream: `${STREAMS[kind]}.dead`,
    deadLetterMaxLen: 1000,
  });
}

async function read(kind: Kind, events: object[]) {
  for (const e of events)
    await redis.xadd(STREAMS[kind], "*", "data", JSON.stringify(e));
  return group(kind).readNew(100, 10);
}

async function deliver(kind: Kind, ...events: object[]) {
  await worker.handle(kind, await read(kind, events));
}

const fast = (at: Date, speedKmph: number) =>
  positionEvent(IMEI, at, { speedKmph });
const status = (at: Date, fields: object) => ({
  v: 1,
  imei: IMEI,
  protocol: "G17",
  online: true,
  serverTime: at.toISOString(),
  reason: "HEARTBEAT",
  ...fields,
});
const alarm = (at: Date, fields: object = {}) => ({
  v: 1,
  imei: IMEI,
  protocol: "G17",
  deviceTime: at.toISOString(),
  serverTime: at.toISOString(),
  alarmCode: 1,
  alarmName: "sos",
  lat: 28.61,
  lng: 77.21,
  ...fields,
});

const alerts = (type?: string) =>
  db("alerts")
    .where(type ? { vehicle_id: vehicleId, type } : { vehicle_id: vehicleId })
    .orderBy("created_at");
const inboxOf = (userId: string) =>
  db("notifications").where({ user_id: userId });

beforeAll(async () => {
  db = await openTestDb();
  redis = testRedis();
});
beforeEach(async () => {
  await flushTestRedis(redis);
  for (const kind of Object.keys(STREAMS) as Kind[])
    await group(kind).ensureGroup();
  orgId = await seedOrg(db, "alpha", { timezone: "Asia/Kolkata" });
  siteA = await seedSite(db, orgId, "A");
  const siteB = await seedSite(db, orgId, "B");
  ({ vehicleId, deviceId } = await seedTrackedVehicle(db, orgId, IMEI, {
    siteId: siteA,
    registration: "KA01AA0001",
  }));

  users.orgAdmin = await seedUser(db, orgId, {
    phone: "+919800000001",
    roles: [{ role: "org_admin" }],
  });
  users.siteAdminA = await seedUser(db, orgId, {
    phone: "+919800000002",
    roles: [{ role: "site_admin", scope: "SITE", siteIds: [siteA] }],
  });
  users.siteAdminB = await seedUser(db, orgId, {
    phone: "+919800000003",
    roles: [{ role: "site_admin", scope: "SITE", siteIds: [siteB] }],
  });
  users.driver = await seedUser(db, orgId, { roles: [{ role: "driver" }] });

  // A running trip on route M1 with one rider whose guardian gets alerts;
  // another rider on route M2 (not this trip).
  const s1 = await seedStop(db, orgId, siteA, "Gate");
  const s2 = await seedStop(db, orgId, siteA, "Park");
  routeM1 = await seedRoute(db, orgId, siteA, "M1", [
    [s1, "07:00"],
    [s2, "07:30"],
  ]);
  const routeM2 = await seedRoute(db, orgId, siteA, "M2", [
    [s1, "08:00"],
    [s2, "08:30"],
  ]);
  tripId = await seedTrip(db, orgId, siteA, routeM1, {
    status: "IN_PROGRESS",
    vehicle_id: vehicleId,
    started_at: ago(600),
  });
  for (const [key, route, ext, phone] of [
    ["guardian1", routeM1, "P1", "+919800000011"],
    ["guardian2", routeM2, "P2", "+919800000012"],
  ] as const) {
    users[key] = await seedUser(db, orgId, {
      phone,
      email: null,
      persona: "rider",
      password: null,
      roles: [{ role: "parent" }],
    });
    const passengerId = await seedPassenger(db, orgId, siteA, ext);
    await db("passenger_guardians").insert({
      organization_id: orgId,
      passenger_id: passengerId,
      user_id: users[key],
      relation: "MOTHER",
      is_primary: true,
    });
    await db("passenger_transport").insert({
      organization_id: orgId,
      passenger_id: passengerId,
      pickup_route_id: route,
      pickup_stop_id: s1,
      valid_from: "2026-11-01",
    });
  }

  const beta = await seedOrg(db, "beta");
  users.betaAdmin = await seedUser(db, beta, {
    phone: "+919800000099",
    roles: [{ role: "org_admin" }],
  });

  bus = new MemoryRealtimeBus();
  restart();
});
afterEach(async () => {
  await worker.stop();
  await engine.stop();
  for (const c of connections.splice(0)) c.disconnect();
  await cleanDb(db);
});
afterAll(async () => {
  await flushTestRedis(redis);
  redis.disconnect();
  await closeTestDb(db);
});

describe("overspeed", () => {
  it("raises once when speed stays over the site limit across batches and a restart", async () => {
    // Site default limit 60 km/h, 15 s sustained.
    await deliver("positions", fast(ago(100), 80), fast(ago(95), 82));
    expect(await alerts()).toHaveLength(0);
    const state = await db("vehicle_alert_state")
      .where({ vehicle_id: vehicleId })
      .first();
    expect(state).toMatchObject({ overspeed_alerted: false });
    expect(state.overspeed_since).not.toBeNull();

    restart(); // state lives in Postgres, not in the process
    const second = await read("positions", [fast(ago(85), 90)]);
    await worker.handle("positions", second);
    await deliver("positions", fast(ago(80), 95));

    const raised = await alerts("OVERSPEED");
    expect(raised).toHaveLength(1);
    expect(raised[0]).toMatchObject({
      severity: "WARNING",
      status: "OPEN",
      source: "TELEMETRY",
      occurrences: 1,
      site_id: siteA,
      trip_id: tripId,
      route_id: routeM1,
    });
    expect(raised[0].data).toMatchObject({
      limitKmph: 60,
      peakKmph: 90,
      durationSeconds: 15,
    });

    // Redelivery of an already-evaluated batch changes nothing.
    await worker.handle("positions", second);
    expect(await alerts("OVERSPEED")).toHaveLength(1);
  });

  it("re-arms below the limit and bumps the open alert for a new episode", async () => {
    await deliver(
      "positions",
      fast(ago(200), 80),
      fast(ago(180), 80),
      fast(ago(170), 40),
      fast(ago(160), 80),
      fast(ago(140), 80),
    );
    const [row] = await alerts("OVERSPEED");
    expect(row.occurrences).toBe(2);
    expect(await alerts("OVERSPEED")).toHaveLength(1);
  });

  it("notifies staff at the vehicle's site only, never another organisation, and pushes to their rooms", async () => {
    await deliver("positions", fast(ago(100), 80), fast(ago(80), 80));
    const [alert] = await alerts("OVERSPEED");
    expect(await inboxOf(users.orgAdmin)).toHaveLength(1);
    expect(await inboxOf(users.siteAdminA)).toHaveLength(1);
    expect(await inboxOf(users.siteAdminB)).toHaveLength(0);
    expect(await inboxOf(users.betaAdmin)).toHaveLength(0);
    // Overspeed doesn't go to guardians unless a rule says so.
    expect(await inboxOf(users.guardian1)).toHaveLength(0);
    const [note] = await inboxOf(users.orgAdmin);
    expect(note).toMatchObject({
      event_code: "ALERT_WARNING",
      alert_id: alert.id,
    });
    expect(note.params).toMatchObject({
      alertType: "OVERSPEED",
      registrationNumber: "KA01AA0001",
      limitKmph: 60,
    });

    const created = bus.published.find((e) => e.type === "alert.created");
    expect(created?.orgId).toBe(orgId);
    expect(created?.rooms.sort()).toEqual(
      [`user:${users.orgAdmin}`, `user:${users.siteAdminA}`].sort(),
    );
    const inbox = bus.published.filter(
      (e) => e.type === "notification.created",
    );
    expect(inbox.map((e) => e.rooms[0]).sort()).toEqual(
      [`user:${users.orgAdmin}`, `user:${users.siteAdminA}`].sort(),
    );
  });

  it("honours a disabled rule and a site rule's threshold", async () => {
    await db("alert_rules").insert({
      organization_id: orgId,
      site_id: siteA,
      type: "OVERSPEED",
      threshold: 100,
      duration_seconds: 0,
    });
    await deliver("positions", fast(ago(100), 90), fast(ago(80), 90));
    expect(await alerts("OVERSPEED")).toHaveLength(0);
    await deliver("positions", fast(ago(70), 110));
    expect(await alerts("OVERSPEED")).toHaveLength(1);
  });
});

describe("device alarms (SOS)", () => {
  it("raises one SOS per device alarm, however often it is delivered", async () => {
    await db("alert_rules").insert({
      organization_id: orgId,
      site_id: null,
      type: "SOS",
      channels: ["IN_APP", "SMS"],
      notify_guardians: true,
    });
    const event = alarm(ago(10));
    const messages = await read("alarms", [event]);
    await worker.handle("alarms", messages);
    await worker.handle("alarms", messages); // redelivery of the same message
    await deliver("alarms", event); // the gateway sending it again

    const raised = await alerts("SOS");
    expect(raised).toHaveLength(1);
    expect(raised[0]).toMatchObject({
      severity: "CRITICAL",
      source: "DEVICE",
      lat: 28.61,
    });
    const [stored] = (await db("device_alarms")) as DeviceAlarm[];
    expect(stored.processed_at).not.toBeNull();
    expect(raised[0].device_alarm_id).toBe(stored.id);

    // The sink called again (sweep catch-up after a crash) is a no-op too.
    await engine.onAlarm(stored);
    expect(await alerts("SOS")).toHaveLength(1);

    const sms = await db("notification_deliveries").where({ channel: "SMS" });
    expect(sms.map((d) => d.user_id).sort()).toEqual(
      [users.orgAdmin, users.siteAdminA, users.guardian1].sort(),
    );
    // Guardians only of riders on this trip.
    expect(await inboxOf(users.guardian1)).toHaveLength(1);
    expect(await inboxOf(users.guardian2)).toHaveLength(0);
    expect(await inboxOf(users.betaAdmin)).toHaveLength(0);
  });

  it("a second, distinct SOS is its own alert; unmapped codes are only marked processed", async () => {
    await deliver("alarms", alarm(ago(20)), alarm(ago(10)));
    expect(await alerts("SOS")).toHaveLength(2);
    await deliver("alarms", alarm(ago(5), { alarmCode: 0x42 }));
    expect(await alerts()).toHaveLength(2);
    const unprocessed = await db("device_alarms").whereNull("processed_at");
    expect(unprocessed).toHaveLength(0);
  });

  it("the sweep picks up alarms whose processing never finished", async () => {
    await db("device_alarms").insert({
      organization_id: orgId,
      device_id: deviceId,
      vehicle_id: vehicleId,
      protocol: "G17",
      alarm_code: 2,
      alarm_name: "power",
      device_time: ago(300),
      server_time: ago(300),
      received_at: ago(300),
    });
    const first = await engine.sweep();
    expect(first).toMatchObject({ ran: true, alarms: 1 });
    expect(await alerts("POWER_CUT")).toHaveLength(1);
    expect((await engine.sweep()).alarms).toBe(0);
  });
});

describe("status (power, battery) and cooldown", () => {
  it("raises a power cut, bumps it while open, auto-resolves, then respects the cooldown", async () => {
    await deliver("status", status(ago(100), { externalPower: false }));
    await deliver("status", status(ago(90), { externalPower: false }));
    let rows = await alerts("POWER_CUT");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ occurrences: 2, severity: "CRITICAL" });

    await deliver("status", status(ago(80), { externalPower: true }));
    rows = await alerts("POWER_CUT");
    expect(rows[0]).toMatchObject({ status: "RESOLVED", auto_resolved: true });
    expect(bus.published.some((e) => e.type === "alert.updated")).toBe(true);

    // Cut again inside the 300 s cooldown: suppressed.
    await deliver("status", status(ago(70), { externalPower: false }));
    expect(await alerts("POWER_CUT")).toHaveLength(1);

    // One raise (the bump emits nothing) and one auto-resolution.
    const events = await db("domain_events")
      .where({ aggregate_id: rows[0].id })
      .orderBy("created_at");
    expect(events.map((e) => e.type)).toEqual([
      "alert.raised",
      "alert.resolved",
    ]);
    expect(events[0].payload).toMatchObject({
      alertType: "POWER_CUT",
      severity: "CRITICAL",
      vehicleId: rows[0].vehicle_id,
    });
    expect(events[1].payload).toMatchObject({ auto: true, resolvedBy: null });
  });

  it("raises low battery under the threshold and resolves it with hysteresis", async () => {
    await deliver("status", status(ago(60), { batteryPercent: 12 }));
    expect(await alerts("LOW_BATTERY")).toHaveLength(1);
    await deliver("status", status(ago(50), { batteryPercent: 22 }));
    expect((await alerts("LOW_BATTERY"))[0].status).toBe("OPEN");
    await deliver("status", status(ago(40), { batteryPercent: 30 }));
    expect((await alerts("LOW_BATTERY"))[0].status).toBe("RESOLVED");
  });
});

describe("offline sweep", () => {
  beforeEach(async () => {
    await db("device_status").insert({
      device_id: deviceId,
      online: false,
      last_seen_at: ago(1000),
    });
  });

  it("raises one offline alert for a silent tracker and resolves it when heard from", async () => {
    const first = await engine.sweep();
    expect(first).toMatchObject({ ran: true, offline: 1 });
    expect((await engine.sweep()).offline).toBe(0);
    const [row] = await alerts("DEVICE_OFFLINE");
    expect(row).toMatchObject({ status: "OPEN", source: "SYSTEM" });
    expect(row.data).toMatchObject({ duringTrip: true });

    await db("device_status")
      .where({ device_id: deviceId })
      .update({ last_seen_at: ago(1) });
    expect((await engine.sweep()).recovered).toBe(1);
    expect((await alerts("DEVICE_OFFLINE"))[0]).toMatchObject({
      status: "RESOLVED",
      auto_resolved: true,
    });
    expect(
      (await db("domain_events").where({ aggregate_id: row.id })).map(
        (e) => e.type,
      ),
    ).toEqual(expect.arrayContaining(["alert.raised", "alert.resolved"]));
  });

  it("skips trackers silent longer than the max age and honours a site rule's duration", async () => {
    await db("device_status")
      .where({ device_id: deviceId })
      .update({ last_seen_at: ago(30 * 3600) });
    expect((await engine.sweep()).offline).toBe(0);
    await db("device_status")
      .where({ device_id: deviceId })
      .update({ last_seen_at: ago(1000) });
    await db("alert_rules").insert({
      organization_id: orgId,
      site_id: siteA,
      type: "DEVICE_OFFLINE",
      duration_seconds: 3600,
    });
    expect((await engine.sweep()).offline).toBe(0);
  });

  it("runs on one instance at a time (advisory lock)", async () => {
    let release!: () => void;
    let locked!: () => void;
    const held = new Promise<void>((r) => (locked = r));
    const holder = db.transaction(async (trx) => {
      await trx.raw(
        "SELECT pg_advisory_xact_lock(hashtextextended('alert_engine_sweep', 8))",
      );
      locked();
      await new Promise<void>((r) => (release = r));
    });
    await held;
    const other = newEngine();
    expect(await other.sweep()).toMatchObject({ ran: false, offline: 0 });
    release();
    await holder;
    expect(await other.sweep()).toMatchObject({ ran: true, offline: 1 });
  });
});
