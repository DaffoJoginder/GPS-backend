import request from "supertest";
import type { Knex } from "knex";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";
import { createApp } from "../../../src/app.js";
import { localDate } from "../../../src/modules/tracking/lib/geo.js";
import { cleanDb, closeTestDb, openTestDb } from "../../helpers/db.js";
import { FakeGeocoder } from "../../helpers/fake-geocoder.js";
import {
  bearer,
  login,
  otpLogin,
  seedOrg,
  seedPassenger,
  seedRoute,
  seedSite,
  seedStaff,
  seedStop,
  seedTrip,
  seedUser,
  seedVehicle,
} from "../../helpers/fixtures.js";
import { seedTrackedVehicle } from "../../helpers/tracking.js";

let db: Knex;
let orgId: string;
let siteA: string;
let siteB: string;
let vehicleA: string;
let deviceA: string;
let vehicleB: string;
let otherVehicle: string;
let routeId: string;
let tripId: string;
let otherTrip: string;
const tokens: Record<string, string> = {};
const app = () => createApp({ db, geocoder: new FakeGeocoder() });
const get = (who: string, path: string) =>
  request(app()).get(path).set(bearer(tokens[who]));
const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000);

beforeAll(async () => {
  db = await openTestDb();
});
beforeEach(async () => {
  orgId = await seedOrg(db, "alpha", { timezone: "Asia/Kolkata" });
  siteA = await seedSite(db, orgId, "A");
  siteB = await seedSite(db, orgId, "B");
  ({ vehicleId: vehicleA, deviceId: deviceA } = await seedTrackedVehicle(
    db,
    orgId,
    "356938035643809",
    { siteId: siteA, registration: "KA01AA0001" },
  ));
  vehicleB = await seedVehicle(db, orgId, "KA01BB0002", { site_id: siteB });
  await seedVehicle(db, orgId, "KA01CC0003"); // no site

  const beta = await seedOrg(db, "beta");
  const betaSite = await seedSite(db, beta, "X");
  otherVehicle = await seedVehicle(db, beta, "KA09XX0009", {
    site_id: betaSite,
  });
  const betaStop = await seedStop(db, beta, betaSite, "Beta stop");
  const betaStop2 = await seedStop(db, beta, betaSite, "Beta stop 2");
  const betaRoute = await seedRoute(db, beta, betaSite, "X1", [
    [betaStop, "07:00"],
    [betaStop2, "07:30"],
  ]);
  otherTrip = await seedTrip(db, beta, betaSite, betaRoute);

  // Live state + history for vehicle A.
  await db("vehicle_live_status").insert({
    vehicle_id: vehicleA,
    organization_id: orgId,
    device_id: deviceA,
    lat: 28.61,
    lng: 77.2,
    speed_kmph: 32,
    heading: 90,
    movement_state: "MOVING",
    recorded_at: minutesAgo(1),
    gps_recorded_at: minutesAgo(1),
  });
  await db("device_status").insert({
    device_id: deviceA,
    online: true,
    last_seen_at: minutesAgo(1),
    battery_percent: 76,
  });
  await db("positions").insert(
    Array.from({ length: 120 }, (_, i) => ({
      organization_id: orgId,
      vehicle_id: vehicleA,
      device_id: deviceA,
      recorded_at: minutesAgo(60 - i * 0.5),
      device_time: minutesAgo(60 - i * 0.5),
      lat: 28.6 + i * 0.0005,
      lng: 77.2,
      speed_kmph: 30,
    })),
  );

  const s1 = await seedStop(db, orgId, siteA, "Gate");
  const s2 = await seedStop(db, orgId, siteA, "Park");
  routeId = await seedRoute(db, orgId, siteA, "M1", [
    [s1, "07:00"],
    [s2, "07:30"],
  ]);

  const driverUser = await seedUser(db, orgId, {
    email: "driver@alpha.test",
    roles: [{ role: "driver" }],
  });
  const driverStaff = await seedStaff(db, orgId, "+919800000001", {
    user_id: driverUser,
    site_id: siteA,
  });
  tripId = await seedTrip(db, orgId, siteA, routeId, {
    status: "IN_PROGRESS",
    vehicle_id: vehicleA,
    driver_staff_id: driverStaff,
    started_at: minutesAgo(30),
  });
  await db("trip_stop_events").insert([
    {
      organization_id: orgId,
      trip_id: tripId,
      stop_id: s1,
      sequence: 1,
      scheduled_at: minutesAgo(20),
      status: "DEPARTED",
      arrived_at: minutesAgo(19),
    },
    {
      organization_id: orgId,
      trip_id: tripId,
      stop_id: s2,
      sequence: 2,
      scheduled_at: minutesAgo(5),
    },
  ]);

  const parent = await seedUser(db, orgId, {
    email: null,
    phone: "+919811111111",
    persona: "rider",
    password: null,
    roles: [{ role: "parent" }],
  });
  const rider = await seedPassenger(db, orgId, siteA, "R-1");
  await db("passenger_guardians").insert({
    organization_id: orgId,
    passenger_id: rider,
    user_id: parent,
    relation: "MOTHER",
    is_primary: true,
  });
  await db("passenger_transport").insert({
    organization_id: orgId,
    passenger_id: rider,
    pickup_route_id: routeId,
    pickup_stop_id: s2,
    valid_from: "2026-01-01",
  });

  await seedUser(db, orgId, {
    email: "admin@alpha.test",
    roles: [{ role: "org_admin" }],
  });
  await seedUser(db, orgId, {
    email: "site@alpha.test",
    roles: [{ role: "site_admin", scope: "SITE", siteIds: [siteA] }],
  });
  tokens.parent = (await otpLogin(app(), "alpha", "+919811111111")).accessToken;
  for (const who of ["admin", "site", "driver"]) {
    tokens[who] = (
      await login(app(), "alpha", `${who}@alpha.test`)
    ).accessToken;
  }
});
afterEach(() => cleanDb(db));
afterAll(() => closeTestDb(db));

describe("GET /api/tracking/live", () => {
  it("lists the organisation's vehicles with live state and trip progress", async () => {
    const res = await get("admin", "/api/tracking/live");
    expect(res.status).toBe(200);
    expect(
      res.body.data.map(
        (v: { registrationNumber: string }) => v.registrationNumber,
      ),
    ).toEqual(["KA01AA0001", "KA01BB0002", "KA01CC0003"]);
    const [a, b] = res.body.data;
    expect(a).toMatchObject({
      vehicleId: vehicleA,
      siteName: "Site A",
      hasDevice: true,
      movementState: "MOVING",
      online: true,
      batteryPercent: 76,
      position: { lat: 28.61, lng: 77.2, source: "GPS" },
      trip: {
        id: tripId,
        routeCode: "M1",
        reached: 1,
        total: 2,
        nextStopName: "Park",
      },
    });
    expect(b).toMatchObject({
      hasDevice: false,
      movementState: "NO_DATA",
      position: null,
    });
  });

  it("derives OFFLINE for a silent device", async () => {
    await db("device_status").update({ last_seen_at: minutesAgo(20) });
    const res = await get("admin", `/api/tracking/vehicles/${vehicleA}/live`);
    expect(res.body.data).toMatchObject({
      movementState: "OFFLINE",
      online: false,
    });
  });

  it("limits a site-scoped user to their sites (no site-less vehicles)", async () => {
    const res = await get("site", "/api/tracking/live");
    expect(
      res.body.data.map((v: { vehicleId: string }) => v.vehicleId),
    ).toEqual([vehicleA]);
    expect(
      (await get("site", `/api/tracking/live?siteId=${siteB}`)).status,
    ).toBe(403);
    expect(
      (await get("site", `/api/tracking/vehicles/${vehicleB}/live`)).status,
    ).toBe(403);
  });

  it("never reaches another organisation", async () => {
    const res = await get(
      "admin",
      `/api/tracking/vehicles/${otherVehicle}/live`,
    );
    expect(res.status).toBe(404);
    expect(res.body.error.messageKey).toBe("tracking.vehicleNotFound");
  });

  it("shows a driver only the vehicle of the trip they crew", async () => {
    const res = await get("driver", "/api/tracking/live");
    expect(
      res.body.data.map((v: { vehicleId: string }) => v.vehicleId),
    ).toEqual([vehicleA]);
    expect(
      (await get("driver", `/api/tracking/vehicles/${vehicleB}/live`)).status,
    ).toBe(403);
  });

  it("shows a parent their child's bus only while its trip runs", async () => {
    let res = await get("parent", "/api/tracking/live");
    expect(
      res.body.data.map((v: { vehicleId: string }) => v.vehicleId),
    ).toEqual([vehicleA]);
    await db("trips")
      .where({ id: tripId })
      .update({ status: "COMPLETED", ended_at: new Date() });
    res = await get("parent", "/api/tracking/live");
    expect(res.body.data).toEqual([]);
    expect(
      (await get("parent", `/api/tracking/vehicles/${vehicleA}/live`)).status,
    ).toBe(403);
  });
});

describe("history, distance and trip track", () => {
  it("returns a downsampled track and the vehicle's stop events", async () => {
    const from = minutesAgo(90).toISOString();
    const to = new Date().toISOString();
    const res = await get(
      "admin",
      `/api/tracking/vehicles/${vehicleA}/history?from=${from}&to=${to}`,
    );
    expect(res.status).toBe(200);
    expect(res.body.data.pointCount).toBe(120);
    // A straight line simplifies to its two ends.
    expect(res.body.data.points).toHaveLength(2);
    expect(res.body.data.points[0]).toMatchObject({ lat: 28.6, source: "GPS" });
    expect(
      res.body.data.stopEvents.map((e: { stopName: string }) => e.stopName),
    ).toEqual(["Gate", "Park"]);
  });

  it("validates the range and the caller's reach", async () => {
    const path = `/api/tracking/vehicles/${vehicleA}/history`;
    const now = Date.now();
    const iso = (ms: number) => new Date(ms).toISOString();
    let res = await get(
      "admin",
      `${path}?from=${iso(now)}&to=${iso(now - 1000)}`,
    );
    expect(res.body.error.messageKey).toBe("tracking.historyRangeInvalid");
    res = await get(
      "admin",
      `${path}?from=${iso(now - 8 * 86_400_000)}&to=${iso(now)}`,
    );
    expect(res.body.error.messageKey).toBe("tracking.historyRangeTooLarge");
    res = await get("admin", `${path}?from=yesterday&to=${iso(now)}`);
    expect(res.status).toBe(400);
    res = await get(
      "site",
      `/api/tracking/vehicles/${vehicleB}/history?from=${iso(now - 1000)}&to=${iso(now)}`,
    );
    expect(res.status).toBe(403);
    expect(
      (await get("driver", `${path}?from=${iso(now - 1000)}&to=${iso(now)}`))
        .status,
    ).toBe(403);
  });

  it("reports distance per org-local day, today by default", async () => {
    const today = localDate(new Date(), "Asia/Kolkata");
    await db("vehicle_daily_distance").insert({
      vehicle_id: vehicleA,
      organization_id: orgId,
      day: today,
      distance_m: 12345.6,
    });
    const res = await get(
      "admin",
      `/api/tracking/vehicles/${vehicleA}/distance`,
    );
    expect(res.body.data).toEqual({
      vehicleId: vehicleA,
      timezone: "Asia/Kolkata",
      days: [{ date: today, distanceM: 12346 }],
      totalM: 12346,
    });
    const bad = await get(
      "admin",
      `/api/tracking/vehicles/${vehicleA}/distance?from=2026-01-01&to=2026-03-01`,
    );
    expect(bad.body.error.messageKey).toBe("tracking.dateRangeInvalid");
  });

  it("returns a trip's track to site staff and its crew, never across organisations", async () => {
    const res = await get("admin", `/api/tracking/trips/${tripId}/track`);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      tripId,
      vehicleId: vehicleA,
      status: "IN_PROGRESS",
    });
    expect(res.body.data.points.length).toBeGreaterThan(0);
    expect(
      (await get("driver", `/api/tracking/trips/${tripId}/track`)).status,
    ).toBe(200);
    expect(
      (await get("parent", `/api/tracking/trips/${tripId}/track`)).status,
    ).toBe(403);
    expect(
      (await get("admin", `/api/tracking/trips/${otherTrip}/track`)).status,
    ).toBe(404);
  });
});
