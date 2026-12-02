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
import { cleanDb, closeTestDb, openTestDb } from "../../helpers/db.js";
import { FakeGeocoder } from "../../helpers/fake-geocoder.js";
import {
  bearer,
  login,
  seedOrg,
  seedRoute,
  seedSite,
  seedStaff,
  seedStop,
  seedTrip,
  seedUser,
  seedVehicle,
} from "../../helpers/fixtures.js";

let db: Knex;
let orgId: string;
let siteA: string;
let siteB: string;
let admin: string;
let siteAdmin: string;
let driver: string;
let driverUser: string;
let driverStaff: string;
const app = () => createApp({ db, geocoder: new FakeGeocoder() });

beforeAll(async () => {
  db = await openTestDb();
});
beforeEach(async () => {
  orgId = await seedOrg(db, "alpha");
  siteA = await seedSite(db, orgId, "A");
  siteB = await seedSite(db, orgId, "B");
  await seedUser(db, orgId, {
    email: "admin@alpha.test",
    roles: [{ role: "org_admin" }],
  });
  await seedUser(db, orgId, {
    email: "site@alpha.test",
    roles: [{ role: "site_admin", scope: "SITE", siteIds: [siteA] }],
  });
  driverUser = await seedUser(db, orgId, {
    email: "driver@alpha.test",
    roles: [{ role: "driver" }],
  });
  driverStaff = await seedStaff(db, orgId, "+919800000001", {
    name: "Dev Driver",
    user_id: driverUser,
    site_id: siteA,
  });
  admin = (await login(app(), "alpha", "admin@alpha.test")).accessToken;
  siteAdmin = (await login(app(), "alpha", "site@alpha.test")).accessToken;
  driver = (await login(app(), "alpha", "driver@alpha.test")).accessToken;
});
afterEach(() => cleanDb(db));
afterAll(() => closeTestDb(db));

const get = (token: string, path: string) =>
  request(app()).get(path).set(bearer(token));
const send = (
  method: "post" | "patch",
  token: string,
  path: string,
  body?: object,
) => request(app())[method](path).set(bearer(token)).send(body);

async function twoStops(siteId: string): Promise<[string, string][]> {
  const s1 = await seedStop(db, orgId, siteId, `First ${siteId.slice(0, 4)}`);
  const s2 = await seedStop(db, orgId, siteId, `Last ${siteId.slice(0, 4)}`);
  return [
    [s1, "07:00"],
    [s2, "07:40"],
  ];
}

describe("POST /api/trips/generate", () => {
  let routeA: string;
  let bus: string;
  let attendant: string;

  beforeEach(async () => {
    bus = await seedVehicle(db, orgId, "KA01", { site_id: siteA });
    attendant = await seedStaff(db, orgId, "+919800000002", {
      kind: "ATTENDANT",
      name: "Asha",
    });
    await db("vehicle_staff").insert([
      {
        organization_id: orgId,
        vehicle_id: bus,
        staff_id: driverStaff,
        role: "PRIMARY",
        valid_from: "2026-01-01",
      },
      {
        organization_id: orgId,
        vehicle_id: bus,
        staff_id: attendant,
        role: "BACKUP",
        valid_from: "2026-12-08",
      },
    ]);
    // Weekdays at site A (Asia/Kolkata by default).
    routeA = await seedRoute(db, orgId, siteA, "A1", await twoStops(siteA), {
      days_of_week: [1, 2, 3, 4, 5],
      default_vehicle_id: bus,
    });
    // Mondays at site B, its bus in maintenance.
    const brokenBus = await seedVehicle(db, orgId, "KB01", {
      site_id: siteB,
      status: "MAINTENANCE",
    });
    await seedRoute(db, orgId, siteB, "B1", await twoStops(siteB), {
      days_of_week: [1],
      default_vehicle_id: brokenBus,
    });
    // Never generated: inactive, or fewer than two stops.
    await seedRoute(db, orgId, siteA, "OFF", await twoStops(siteA), {
      active: false,
    });
    await seedRoute(db, orgId, siteA, "ONE", [
      [await seedStop(db, orgId, siteA, "Lonely"), "07:00"],
    ]);
    await db("site_holidays").insert([
      {
        organization_id: orgId,
        site_id: siteA,
        date: "2026-12-09",
        name: "Founders day",
        suspends_transport: true,
      },
      {
        organization_id: orgId,
        site_id: siteA,
        date: "2026-12-10",
        name: "Classes off, buses run",
        suspends_transport: false,
      },
    ]);
  });

  const week = { from: "2026-12-07", to: "2026-12-13" };

  it("creates trips on the route's weekdays, skipping holidays, and is idempotent", async () => {
    const res = await send("post", admin, "/api/trips/generate", week);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      ...week,
      created: 5,
      existing: 0,
      skippedHolidays: 1,
    });
    const dates = (
      await db("trips").where({ route_id: routeA }).orderBy("trip_date")
    ).map((t: { trip_date: string }) => t.trip_date);
    expect(dates).toEqual([
      "2026-12-07",
      "2026-12-08",
      "2026-12-10",
      "2026-12-11",
    ]);

    const again = await send("post", admin, "/api/trips/generate", week);
    expect(again.body.data).toMatchObject({ created: 0, existing: 5 });
    expect((await db("trips").count({ n: "*" }))[0].n).toBe("5");
  });

  it("plans times in the site's time zone and copies vehicle, crew and stops", async () => {
    await send("post", admin, "/api/trips/generate", week);
    const monday = await db("trips")
      .where({ route_id: routeA, trip_date: "2026-12-07" })
      .first();
    expect(monday.planned_start.toISOString()).toBe("2026-12-07T01:30:00.000Z");
    expect(monday.planned_end.toISOString()).toBe("2026-12-07T02:10:00.000Z");
    expect(monday).toMatchObject({
      vehicle_id: bus,
      driver_staff_id: driverStaff,
      attendant_staff_id: null,
      status: "SCHEDULED",
    });
    const tuesday = await db("trips")
      .where({ route_id: routeA, trip_date: "2026-12-08" })
      .first();
    expect(tuesday.attendant_staff_id).toBe(attendant);
    expect(
      await db("trip_stop_events")
        .where({ trip_id: monday.id })
        .count({ n: "*" }),
    ).toEqual([{ n: "2" }]);

    const detail = await get(admin, `/api/trips/${monday.id}`);
    expect(detail.body.data).toMatchObject({
      tripDate: "2026-12-07",
      route: { code: "A1", direction: "PICKUP", shift: "MORNING" },
      vehicle: { id: bus, registrationNumber: "KA01" },
      driver: { id: driverStaff, name: "Dev Driver" },
      attendant: null,
      note: null,
    });
    expect(detail.body.data.stops).toHaveLength(2);
    expect(detail.body.data.stops[0]).toMatchObject({
      sequence: 1,
      status: "PENDING",
      scheduledAt: "2026-12-07T01:30:00.000Z",
    });

    // The bus in maintenance leaves the trip without a vehicle, with a note.
    const atB = await db("trips").where({ site_id: siteB }).first();
    expect(atB).toMatchObject({
      vehicle_id: null,
      note: "transport.vehicleUnavailable",
    });
  });

  it("uses each site's own time zone", async () => {
    await db("sites")
      .where({ id: siteB })
      .update({ timezone: "America/New_York" });
    await send("post", admin, "/api/trips/generate", week);
    const atB = await db("trips").where({ site_id: siteB }).first();
    expect(atB.planned_start.toISOString()).toBe("2026-12-07T12:00:00.000Z");
  });

  it("scopes generation to the caller's sites", async () => {
    const own = await send("post", siteAdmin, "/api/trips/generate", week);
    expect(own.body.data.created).toBe(4);
    const other = await send("post", siteAdmin, "/api/trips/generate", {
      ...week,
      siteId: siteB,
    });
    expect(other.status).toBe(403);
    expect(
      (await send("post", driver, "/api/trips/generate", week)).status,
    ).toBe(403);
  });

  it("refuses an inverted or over-long range", async () => {
    for (const range of [
      { from: "2026-12-10", to: "2026-12-09" },
      { from: "2026-12-01", to: "2027-01-01" },
    ]) {
      const res = await send("post", admin, "/api/trips/generate", range);
      expect(res.status).toBe(400);
      expect(res.body.error.messageKey).toBe("transport.generateRangeInvalid");
    }
    expect(
      (
        await send("post", admin, "/api/trips/generate", {
          from: "2026-13-01",
          to: "2026-12-01",
        })
      ).status,
    ).toBe(400);
  });
});

describe("GET /api/trips", () => {
  let tripA: string;
  beforeEach(async () => {
    const routeA = await seedRoute(db, orgId, siteA, "A1");
    const routeB = await seedRoute(db, orgId, siteB, "B1");
    tripA = await seedTrip(db, orgId, siteA, routeA, {
      driver_staff_id: driverStaff,
    });
    await seedTrip(db, orgId, siteB, routeB);
    await seedTrip(db, orgId, siteA, routeA, {
      trip_date: "2026-12-01",
      planned_start: "2026-12-01T02:00:00Z",
      planned_end: "2026-12-01T03:00:00Z",
    });
    const other = await seedOrg(db, "beta");
    const otherSite = await seedSite(db, other, "Z");
    await seedTrip(
      db,
      other,
      otherSite,
      await seedRoute(db, other, otherSite, "Z1"),
    );
  });

  it("lists one date's trips, filtered by site and status", async () => {
    const res = await get(admin, "/api/trips?date=2026-11-30");
    expect(res.status).toBe(200);
    expect(res.body.meta.total).toBe(2);
    expect(
      (await get(admin, `/api/trips?date=2026-11-30&siteId=${siteB}`)).body.data
        .length,
    ).toBe(1);
    expect(
      (await get(admin, "/api/trips?date=2026-11-30&status=COMPLETED")).body
        .meta.total,
    ).toBe(0);
    expect(
      (await get(admin, "/api/trips?date=2026-12-01")).body.meta.total,
    ).toBe(1);
    expect((await get(admin, "/api/trips?date=30-11-2026")).status).toBe(400);
  });

  it("gives each trip its site's time zone (trip days and times are local to it)", async () => {
    await db("sites").where({ id: siteB }).update({ timezone: "Asia/Dubai" });
    const res = await get(admin, "/api/trips?date=2026-11-30");
    const zoneOf = Object.fromEntries(
      res.body.data.map((t: { site: { id: string; timezone: string } }) => [
        t.site.id,
        t.site.timezone,
      ]),
    );
    expect(zoneOf[siteB]).toBe("Asia/Dubai");
    expect(Object.values(zoneOf)).toContain("Asia/Kolkata");
  });

  it("keeps a SITE-scoped admin to their sites and a driver to their own trips", async () => {
    const scoped = await get(siteAdmin, "/api/trips?date=2026-11-30");
    expect(scoped.body.data.map((t: { id: string }) => t.id)).toEqual([tripA]);
    const own = await get(driver, "/api/trips?date=2026-11-30");
    expect(own.status).toBe(200);
    expect(own.body.data.map((t: { id: string }) => t.id)).toEqual([tripA]);
  });

  it("lets crew read their trip and nobody else's; hides other organisations'", async () => {
    expect((await get(driver, `/api/trips/${tripA}`)).status).toBe(200);
    const notMine = await seedTrip(
      db,
      orgId,
      siteA,
      await seedRoute(db, orgId, siteA, "A2"),
    );
    const res = await get(driver, `/api/trips/${notMine}`);
    expect(res.status).toBe(403);
    expect(res.body.error.messageKey).toBe("access.scopeOutOfBounds");
    const foreign = await db("trips")
      .whereNot({ organization_id: orgId })
      .first();
    expect((await get(admin, `/api/trips/${foreign.id}`)).status).toBe(404);
  });
});

describe("trip lifecycle", () => {
  let route: string;
  let bus: string;
  beforeEach(async () => {
    route = await seedRoute(db, orgId, siteA, "A1");
    bus = await seedVehicle(db, orgId, "KA01", { site_id: siteA });
  });

  it("starts and ends a trip once; refuses to start without a vehicle", async () => {
    const empty = await seedTrip(db, orgId, siteA, route);
    const none = await send("post", admin, `/api/trips/${empty}/start`);
    expect(none.status).toBe(409);
    expect(none.body.error.messageKey).toBe("transport.tripNoVehicle");

    const trip = await seedTrip(db, orgId, siteA, route, {
      trip_date: "2026-12-01",
      vehicle_id: bus,
    });
    const early = await send("post", admin, `/api/trips/${trip}/end`);
    expect(early.body.error.messageKey).toBe("transport.tripNotInProgress");
    const started = await send("post", admin, `/api/trips/${trip}/start`);
    expect(started.status).toBe(200);
    expect(started.body.data.status).toBe("IN_PROGRESS");
    expect(started.body.data.startedAt).not.toBeNull();
    const twice = await send("post", admin, `/api/trips/${trip}/start`);
    expect(twice.status).toBe(409);
    expect(twice.body.error.messageKey).toBe("transport.tripNotScheduled");
    const ended = await send("post", admin, `/api/trips/${trip}/end`);
    expect(ended.body.data.status).toBe("COMPLETED");
    const again = await send("post", admin, `/api/trips/${trip}/end`);
    expect(again.status).toBe(409);
    expect(again.body.error.messageKey).toBe("transport.tripAlreadyEnded");

    // One domain event per transition, none for the refused calls.
    const events = await db("domain_events")
      .where({ aggregate_id: trip })
      .orderBy("created_at");
    expect(events.map((e) => e.type)).toEqual(["trip.started", "trip.ended"]);
    expect(events[0]).toMatchObject({
      organization_id: orgId,
      aggregate_type: "trip",
      version: 1,
    });
    expect(events[0].payload).toMatchObject({
      tripId: trip,
      routeId: route,
      siteId: siteA,
      vehicleId: bus,
      tripDate: "2026-12-01",
      startedAt: started.body.data.startedAt,
    });
    expect(events[1].payload).toMatchObject({ auto: false });
    expect(await db("domain_events").where({ aggregate_id: empty })).toEqual(
      [],
    );
  });

  it("starts only once when two requests race", async () => {
    const trip = await seedTrip(db, orgId, siteA, route, { vehicle_id: bus });
    const results = await Promise.all([
      send("post", admin, `/api/trips/${trip}/start`),
      send("post", admin, `/api/trips/${trip}/start`),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(
      await db("domain_events").where({
        aggregate_id: trip,
        type: "trip.started",
      }),
    ).toHaveLength(1);
  });

  it("lets the crew driver operate their trip but not cancel or reassign it", async () => {
    const mine = await seedTrip(db, orgId, siteA, route, {
      vehicle_id: bus,
      driver_staff_id: driverStaff,
    });
    const notMine = await seedTrip(db, orgId, siteA, route, {
      trip_date: "2026-12-01",
      vehicle_id: bus,
    });
    expect(
      (await send("post", driver, `/api/trips/${mine}/start`)).status,
    ).toBe(200);
    expect(
      (await send("post", driver, `/api/trips/${notMine}/start`)).status,
    ).toBe(403);
    expect(
      (await send("post", driver, `/api/trips/${mine}/cancel`, {})).status,
    ).toBe(403);
    expect(
      (await send("patch", driver, `/api/trips/${mine}`, { vehicleId: null }))
        .status,
    ).toBe(403);
  });

  it("keeps a SITE-scoped admin to their sites' trips", async () => {
    const routeB = await seedRoute(db, orgId, siteB, "B1");
    const atB = await seedTrip(db, orgId, siteB, routeB, { vehicle_id: bus });
    expect(
      (await send("post", siteAdmin, `/api/trips/${atB}/start`)).status,
    ).toBe(403);
    expect(
      (await send("post", siteAdmin, `/api/trips/${atB}/cancel`, {})).status,
    ).toBe(403);
  });

  it("cancels an open trip with a reason", async () => {
    const trip = await seedTrip(db, orgId, siteA, route);
    const res = await send("post", siteAdmin, `/api/trips/${trip}/cancel`, {
      reason: "Strike",
    });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      status: "CANCELLED",
      cancelReason: "Strike",
    });
    const again = await send("post", admin, `/api/trips/${trip}/cancel`, {});
    expect(again.status).toBe(409);
    expect(again.body.error.messageKey).toBe("transport.tripAlreadyEnded");
    const events = await db("domain_events").where({ aggregate_id: trip });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: "trip.cancelled" });
    expect(events[0].payload).toMatchObject({ reason: "Strike" });
  });

  it("reassigns vehicle and crew, checking site, kind and status", async () => {
    const trip = await seedTrip(db, orgId, siteA, route, {
      note: "transport.vehicleUnavailable",
    });
    const atB = await seedVehicle(db, orgId, "KB01", { site_id: siteB });
    const broken = await seedVehicle(db, orgId, "KA02", {
      site_id: siteA,
      status: "MAINTENANCE",
    });
    const attendant = await seedStaff(db, orgId, "+919800000003", {
      kind: "ATTENDANT",
    });
    const away = await seedStaff(db, orgId, "+919800000004", {
      site_id: siteB,
    });
    const path = `/api/trips/${trip}`;
    const cases: [object, number, string][] = [
      [{ vehicleId: atB }, 400, "transport.vehicleWrongSite"],
      [{ vehicleId: broken }, 409, "transport.vehicleUnavailable"],
      [{ driverStaffId: attendant }, 400, "transport.staffWrongKind"],
      [{ driverStaffId: away }, 409, "transport.staffUnavailable"],
      [{}, 400, "transport.invalidRequest"],
    ];
    for (const [body, status, key] of cases) {
      const res = await send("patch", admin, path, body);
      expect(res.status).toBe(status);
      expect(res.body.error.messageKey).toBe(key);
    }
    const ok = await send("patch", admin, path, {
      vehicleId: bus,
      driverStaffId: driverStaff,
      attendantStaffId: attendant,
    });
    expect(ok.status).toBe(200);
    expect(ok.body.data).toMatchObject({
      vehicle: { id: bus },
      driver: { id: driverStaff },
      attendant: { id: attendant },
      note: null,
    });
    await db("trips").where({ id: trip }).update({ status: "COMPLETED" });
    const closed = await send("patch", admin, path, { vehicleId: null });
    expect(closed.status).toBe(409);
  });

  it("swaps only the vehicle while the unchanged driver has gone INACTIVE", async () => {
    const trip = await seedTrip(db, orgId, siteA, route, {
      vehicle_id: bus,
      driver_staff_id: driverStaff,
    });
    await db("staff_profiles")
      .where({ id: driverStaff })
      .update({ status: "INACTIVE" });
    const spare = await seedVehicle(db, orgId, "KA09", { site_id: siteA });
    const path = `/api/trips/${trip}`;

    const vehicleOnly = await send("patch", admin, path, { vehicleId: spare });
    expect(vehicleOnly.status).toBe(200);
    expect(vehicleOnly.body.data).toMatchObject({
      vehicle: { id: spare },
      driver: { id: driverStaff },
    });

    // The form echoes the unchanged driver: still no re-check.
    const echoed = await send("patch", admin, path, {
      vehicleId: bus,
      driverStaffId: driverStaff,
      attendantStaffId: null,
    });
    expect(echoed.status).toBe(200);
    expect(echoed.body.data).toMatchObject({
      vehicle: { id: bus },
      driver: { id: driverStaff },
      attendant: null,
    });

    // Changed values are still checked: another site's vehicle, an inactive driver.
    const atB = await seedVehicle(db, orgId, "KB09", { site_id: siteB });
    const wrongSite = await send("patch", admin, path, {
      vehicleId: atB,
      driverStaffId: driverStaff,
    });
    expect(wrongSite.status).toBe(400);
    expect(wrongSite.body.error.messageKey).toBe("transport.vehicleWrongSite");
    const otherInactive = await seedStaff(db, orgId, "+919800000009", {
      status: "INACTIVE",
    });
    await db("trips").where({ id: trip }).update({ driver_staff_id: null });
    const relink = await send("patch", admin, path, {
      driverStaffId: driverStaff,
    });
    expect(relink.status).toBe(409);
    expect(relink.body.error.messageKey).toBe("transport.staffUnavailable");
    expect(
      (await send("patch", admin, path, { driverStaffId: otherInactive }))
        .status,
    ).toBe(409);
    expect((await send("patch", admin, path, {})).status).toBe(400);
  });
});
