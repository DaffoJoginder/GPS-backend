import { randomUUID } from "node:crypto";
import type { Knex } from "knex";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../../src/app.js";
import { dateInZone } from "../../../src/modules/transport/index.js";
import { cleanDb, closeTestDb, openTestDb } from "../../helpers/db.js";
import {
  bearer,
  login,
  seedOrg,
  seedPassenger,
  seedRoute,
  seedSite,
  seedTrip,
  seedUser,
  seedVehicle,
} from "../../helpers/fixtures.js";
import { seedTrackedVehicle } from "../../helpers/tracking.js";

let db: Knex;
let siteA: string;
let siteB: string;
const tokens: Record<string, string> = {};
const app = () => createApp({ db });
const get = (who: string, path: string) =>
  request(app()).get(path).set(bearer(tokens[who]));

async function alert(
  orgId: string,
  vehicleId: string,
  siteId: string | null,
  fields: Record<string, unknown> = {},
) {
  await db("alerts").insert({
    organization_id: orgId,
    vehicle_id: vehicleId,
    site_id: siteId,
    type: "SOS",
    severity: "CRITICAL",
    source: "FIELD",
    dedupe_key: randomUUID(),
    triggered_at: new Date(),
    last_occurred_at: new Date(),
    ...fields,
  });
}

beforeAll(async () => {
  db = await openTestDb();
});
afterAll(async () => {
  await cleanDb(db);
  await closeTestDb(db);
});

beforeEach(async () => {
  await cleanDb(db);
  const today = dateInZone(new Date(), "Asia/Kolkata");
  const orgId = await seedOrg(db, "alpha", { timezone: "Asia/Kolkata" });
  siteA = await seedSite(db, orgId, "A");
  siteB = await seedSite(db, orgId, "B");

  // Fleet: A has a moving tracked bus and a silent one; B has one without a device.
  const moving = await seedTrackedVehicle(db, orgId, "356938035643801", {
    registration: "KA01A0001",
    siteId: siteA,
  });
  const silent = await seedTrackedVehicle(db, orgId, "356938035643802", {
    registration: "KA01A0002",
    siteId: siteA,
  });
  const bare = await seedVehicle(db, orgId, "KA01B0001", { site_id: siteB });
  const now = new Date();
  const old = new Date(now.getTime() - 3600_000);
  await db("device_status").insert([
    { device_id: moving.deviceId, online: true, last_seen_at: now },
    { device_id: silent.deviceId, online: true, last_seen_at: old },
  ]);
  for (const [v, at] of [
    [moving.vehicleId, now],
    [silent.vehicleId, old],
  ] as const) {
    await db("vehicle_live_status").insert({
      vehicle_id: v,
      organization_id: orgId,
      lat: 12.9,
      lng: 77.6,
      speed_kmph: 40,
      movement_state: "MOVING",
      recorded_at: at,
    });
  }
  await db("vehicle_daily_distance").insert([
    {
      organization_id: orgId,
      vehicle_id: moving.vehicleId,
      day: today,
      distance_m: 12_345,
    },
    { organization_id: orgId, vehicle_id: bare, day: today, distance_m: 1_000 },
  ]);

  // Trips today: two at A (one running, one scheduled), one completed at B.
  const r1 = await seedRoute(db, orgId, siteA, "M1");
  const r2 = await seedRoute(db, orgId, siteA, "M2");
  const r3 = await seedRoute(db, orgId, siteB, "B1");
  const running = await seedTrip(db, orgId, siteA, r1, {
    trip_date: today,
    status: "IN_PROGRESS",
    vehicle_id: moving.vehicleId,
    started_at: now,
  });
  await seedTrip(db, orgId, siteA, r2, { trip_date: today });
  await seedTrip(db, orgId, siteB, r3, {
    trip_date: today,
    status: "COMPLETED",
  });
  const rider = await seedPassenger(db, orgId, siteA, "P1");
  await db("trip_attendance").insert({
    organization_id: orgId,
    trip_id: running,
    passenger_id: rider,
    event: "BOARDED",
    marked_at: now,
  });

  await alert(orgId, moving.vehicleId, siteA);
  await alert(orgId, bare, siteB, {
    type: "OVERSPEED",
    severity: "WARNING",
    source: "TELEMETRY",
  });
  await alert(orgId, moving.vehicleId, siteA, {
    type: "POWER_CUT",
    severity: "WARNING",
    source: "DEVICE",
    status: "RESOLVED",
  });

  // Another organisation's data never shows.
  const beta = await seedOrg(db, "beta");
  const betaSite = await seedSite(db, beta, "X");
  const betaVehicle = await seedVehicle(db, beta, "KA09X0001", {
    site_id: betaSite,
  });
  await alert(beta, betaVehicle, betaSite);

  await seedUser(db, orgId, {
    email: "admin@a.test",
    roles: [{ role: "org_admin" }],
  });
  await seedUser(db, orgId, {
    email: "siteadmin@a.test",
    roles: [{ role: "site_admin", scope: "SITE", siteIds: [siteA] }],
  });
  await seedUser(db, orgId, {
    email: "driver@a.test",
    roles: [{ role: "driver" }],
  });
  const [role] = await db("roles")
    .insert({ organization_id: orgId, name: "Viewer" })
    .returning("id");
  await db("role_permissions").insert({
    role_id: role.id,
    permission_code: "report.view",
  });
  await seedUser(db, orgId, {
    email: "viewer@a.test",
    roles: [{ role: role.id }],
  });
  for (const who of ["admin", "siteadmin", "driver", "viewer"]) {
    tokens[who] = (await login(app(), "alpha", `${who}@a.test`)).accessToken;
  }
});

describe("GET /api/dashboard", () => {
  it("summarises today for the whole organisation", async () => {
    const res = await get("admin", "/api/dashboard");
    expect(res.status).toBe(200);
    const d = res.body.data;
    expect(d.timezone).toBe("Asia/Kolkata");
    expect(d.fleet).toEqual({
      total: 3,
      moving: 1,
      idle: 0,
      stopped: 0,
      offline: 1,
      noData: 1,
      withoutDevice: 1,
    });
    expect(d.trips).toMatchObject({
      total: 3,
      scheduled: 1,
      inProgress: 1,
      completed: 1,
    });
    expect(d.attendance).toEqual({ boarded: 1, alighted: 0, absent: 0 });
    expect(d.alerts.open).toEqual({ critical: 1, warning: 1, info: 0 });
    expect(d.alerts.raisedToday).toBe(3);
    expect(d.distanceKm).toBe(13.3);
    expect(d.activeTrips).toHaveLength(1);
    expect(d.activeTrips[0]).toMatchObject({
      routeCode: "M1",
      vehicleRegistration: "KA01A0001",
    });
    expect(d.recentAlerts).toHaveLength(2);
  });

  it("limits a site-scoped caller to their sites", async () => {
    const res = await get("siteadmin", "/api/dashboard");
    expect(res.status).toBe(200);
    expect(res.body.data.fleet.total).toBe(2);
    expect(res.body.data.trips.total).toBe(2);
    expect(res.body.data.alerts.open).toEqual({
      critical: 1,
      warning: 0,
      info: 0,
    });
    expect(res.body.data.distanceKm).toBe(12.3);
  });

  it("filters to one site and refuses a site outside the caller's scope", async () => {
    const one = await get("admin", `/api/dashboard?siteId=${siteB}`);
    expect(one.body.data.fleet.total).toBe(1);
    expect(one.body.data.siteId).toBe(siteB);
    const out = await get("siteadmin", `/api/dashboard?siteId=${siteB}`);
    expect(out.status).toBe(403);
    expect(out.body.error.messageKey).toBe("access.scopeOutOfBounds");
    const bad = await get("admin", "/api/dashboard?siteId=nope");
    expect(bad.status).toBe(400);
    expect(bad.body.error.messageKey).toBe("dashboard.invalidRequest");
  });

  it("hides attendance without passenger.view and refuses callers without report.view", async () => {
    const viewer = await get("viewer", "/api/dashboard");
    expect(viewer.status).toBe(200);
    expect(viewer.body.data.attendance).toBeNull();
    expect((await get("driver", "/api/dashboard")).status).toBe(403);
    expect((await request(app()).get("/api/dashboard")).status).toBe(401);
  });
});
