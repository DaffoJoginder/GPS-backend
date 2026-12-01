import { randomUUID } from "node:crypto";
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
import { dateInZone } from "../../../src/modules/transport/index.js";
import { cleanDb, closeTestDb, openTestDb } from "../../helpers/db.js";
import { FakeGeocoder } from "../../helpers/fake-geocoder.js";
import {
  bearer,
  login,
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

let db: Knex;
let orgId: string;
let site: string;
let driver: string;
let attendant: string;
let otherDriver: string;
let siteAdmin: string;
let otherOrgDriver: string;
let myTrip: string;
let otherTrip: string;
let yesterdayTrip: string;
let foreignTrip: string;
let rider: string;
let bus: string;
const app = () => createApp({ db, geocoder: new FakeGeocoder() });
const today = () => dateInZone(new Date(), "Asia/Kolkata");

beforeAll(async () => {
  db = await openTestDb();
});
beforeEach(async () => {
  orgId = await seedOrg(db, "alpha", { timezone: "Asia/Kolkata" });
  site = await seedSite(db, orgId, "A");
  const driverUser = await seedUser(db, orgId, {
    email: "driver@alpha.test",
    persona: "driver",
    roles: [{ role: "driver" }],
  });
  const attendantUser = await seedUser(db, orgId, {
    email: "att@alpha.test",
    persona: "attendant",
    roles: [{ role: "attendant" }],
  });
  const otherUser = await seedUser(db, orgId, {
    email: "driver2@alpha.test",
    persona: "driver",
    roles: [{ role: "driver" }],
  });
  await seedUser(db, orgId, {
    email: "site@alpha.test",
    roles: [{ role: "site_admin", scope: "SITE", siteIds: [site] }],
  });
  const me = await seedStaff(db, orgId, "+919800000001", {
    user_id: driverUser,
  });
  const att = await seedStaff(db, orgId, "+919800000002", {
    user_id: attendantUser,
    kind: "ATTENDANT",
  });
  const other = await seedStaff(db, orgId, "+919800000003", {
    user_id: otherUser,
  });
  const gate = await seedStop(db, orgId, site, "Gate");
  const school = await seedStop(db, orgId, site, "School");
  const r1 = await seedRoute(db, orgId, site, "R1", [
    [gate, "07:00"],
    [school, "07:30"],
  ]);
  const r2 = await seedRoute(db, orgId, site, "R2", [
    [gate, "08:00"],
    [school, "08:30"],
  ]);
  bus = await seedVehicle(db, orgId, "KA01", { site_id: site });
  const soon = new Date(Date.now() + 10 * 60_000);
  myTrip = await seedTrip(db, orgId, site, r1, {
    trip_date: today(),
    vehicle_id: bus,
    driver_staff_id: me,
    attendant_staff_id: att,
    planned_start: soon,
    planned_end: new Date(soon.getTime() + 3_600_000),
  });
  for (const [i, stopId] of [gate, school].entries()) {
    await db("trip_stop_events").insert({
      organization_id: orgId,
      trip_id: myTrip,
      stop_id: stopId,
      sequence: i + 1,
      scheduled_at: soon,
    });
  }
  otherTrip = await seedTrip(db, orgId, site, r2, {
    trip_date: today(),
    vehicle_id: bus,
    driver_staff_id: other,
  });
  // A trip of mine on another day (not today's list).
  yesterdayTrip = await seedTrip(db, orgId, site, r2, {
    trip_date: "2026-01-05",
    status: "COMPLETED",
    driver_staff_id: me,
  });
  rider = await seedPassenger(db, orgId, site, "P1", { first_name: "Asha" });
  await db("passenger_transport").insert({
    organization_id: orgId,
    passenger_id: rider,
    pickup_route_id: r1,
    pickup_stop_id: gate,
    valid_from: "2026-01-01",
  });

  const beta = await seedOrg(db, "beta", { timezone: "Asia/Kolkata" });
  const betaSite = await seedSite(db, beta, "B");
  const betaUser = await seedUser(db, beta, {
    email: "driver@beta.test",
    persona: "driver",
    roles: [{ role: "driver" }],
  });
  const betaStaff = await seedStaff(db, beta, "+919800000009", {
    user_id: betaUser,
  });
  const betaStop = await seedStop(db, beta, betaSite, "X");
  const betaStop2 = await seedStop(db, beta, betaSite, "Y");
  const betaRoute = await seedRoute(db, beta, betaSite, "B1", [
    [betaStop, "07:00"],
    [betaStop2, "07:30"],
  ]);
  foreignTrip = await seedTrip(db, beta, betaSite, betaRoute, {
    trip_date: today(),
    driver_staff_id: betaStaff,
  });

  driver = (await login(app(), "alpha", "driver@alpha.test")).accessToken;
  attendant = (await login(app(), "alpha", "att@alpha.test")).accessToken;
  otherDriver = (await login(app(), "alpha", "driver2@alpha.test")).accessToken;
  siteAdmin = (await login(app(), "alpha", "site@alpha.test")).accessToken;
  otherOrgDriver = (await login(app(), "beta", "driver@beta.test")).accessToken;
});
afterEach(() => cleanDb(db));
afterAll(() => closeTestDb(db));

const get = (token: string, path: string) =>
  request(app()).get(path).set(bearer(token));
const post = (token: string, path: string, body?: object) =>
  request(app()).post(path).set(bearer(token)).send(body);

describe("GET /api/field/trips", () => {
  it("lists only today's trips the caller crews, in the org time zone", async () => {
    const res = await get(driver, "/api/field/trips");
    expect(res.status).toBe(200);
    expect(res.body.data.date).toBe(today());
    expect(res.body.data.trips.map((t: { id: string }) => t.id)).toEqual([
      myTrip,
    ]);
    expect(res.body.data.trips[0]).toMatchObject({
      role: "DRIVER",
      route: { code: "R1" },
      vehicle: { registrationNumber: "KA01" },
      progress: { reached: 0, total: 2 },
    });
    const att = await get(attendant, "/api/field/trips");
    expect(att.body.data.trips).toHaveLength(1);
    expect(att.body.data.trips[0].role).toBe("ATTENDANT");
    const other = await get(otherDriver, "/api/field/trips");
    expect(other.body.data.trips.map((t: { id: string }) => t.id)).toEqual([
      otherTrip,
    ]);
    expect(yesterdayTrip).toBeTruthy();
  });

  it("includes my trip still running from an earlier day", async () => {
    await db("trips")
      .where({ id: yesterdayTrip })
      .update({ status: "IN_PROGRESS", ended_at: null });
    const res = await get(driver, "/api/field/trips");
    expect(res.body.data.trips.map((t: { id: string }) => t.id)).toContain(
      yesterdayTrip,
    );
  });

  it("is not for staff without trip.view.own, nor another organisation", async () => {
    expect((await get(siteAdmin, "/api/field/trips")).status).toBe(200);
    expect((await get(siteAdmin, "/api/field/trips")).body.data.trips).toEqual(
      [],
    );
    const beta = await get(otherOrgDriver, "/api/field/trips");
    expect(beta.body.data.trips.map((t: { id: string }) => t.id)).toEqual([
      foreignTrip,
    ]);
  });
});

describe("GET /api/field/trips/:id", () => {
  it("returns stops, roster and the crew's actions", async () => {
    const res = await get(driver, `/api/field/trips/${myTrip}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      id: myTrip,
      status: "SCHEDULED",
      actions: { start: true, end: false, markAttendance: false, sos: true },
    });
    expect(res.body.data.stops.map((s: { name: string }) => s.name)).toEqual([
      "Gate",
      "School",
    ]);
    expect(res.body.data.roster.stops[0].passengers[0]).toMatchObject({
      id: rider,
      name: "Asha",
      state: "NONE",
    });
    // The attendant can't start or end (no trip.operate).
    const att = await get(attendant, `/api/field/trips/${myTrip}`);
    expect(att.body.data.actions).toMatchObject({ start: false, end: false });
  });

  it("gives crew their trip's roster but not the passenger directory (no rider or guardian data)", async () => {
    for (const crew of [driver, attendant]) {
      const roster = await get(crew, `/api/field/trips/${myTrip}`);
      expect(roster.status).toBe(200);
      expect(roster.body.data.roster.stops[0].passengers[0].id).toBe(rider);

      const list = await get(crew, "/api/passengers");
      expect(list.status).toBe(403);
      const one = await get(crew, `/api/passengers/${rider}`);
      expect(one.status).toBe(403);
      const guardians = await get(crew, `/api/passengers/${rider}/guardians`);
      expect(guardians.status).toBe(403);
    }
  });

  it("refuses anyone not on the crew, even site staff (403), and other organisations (404)", async () => {
    const other = await get(otherDriver, `/api/field/trips/${myTrip}`);
    expect(other.status).toBe(403);
    expect(other.body.error.messageKey).toBe("field.notCrew");
    expect((await get(siteAdmin, `/api/field/trips/${myTrip}`)).status).toBe(
      403,
    );
    expect(
      (await get(otherOrgDriver, `/api/field/trips/${myTrip}`)).status,
    ).toBe(404);
    expect((await get(driver, `/api/field/trips/${foreignTrip}`)).status).toBe(
      404,
    );
    expect((await get(driver, "/api/field/trips/not-a-uuid")).status).toBe(404);
  });
});

describe("crew operations through the shared endpoints", () => {
  it("lets the crew start, mark and end only their own trip", async () => {
    expect((await post(otherDriver, `/api/trips/${myTrip}/start`)).status).toBe(
      403,
    );
    expect((await post(attendant, `/api/trips/${myTrip}/start`)).status).toBe(
      403,
    );
    const started = await post(driver, `/api/trips/${myTrip}/start`);
    expect(started.status).toBe(200);
    expect(started.body.data.status).toBe("IN_PROGRESS");

    const marks = { marks: [{ passengerId: rider, event: "BOARDED" }] };
    expect(
      (await post(otherDriver, `/api/trips/${myTrip}/attendance/batch`, marks))
        .status,
    ).toBe(403);
    const marked = await post(
      attendant,
      `/api/trips/${myTrip}/attendance/batch`,
      marks,
    );
    expect(marked.status).toBe(200);
    expect(marked.body.data).toMatchObject({ recorded: 1, rejected: 0 });

    const detail = await get(driver, `/api/field/trips/${myTrip}`);
    expect(detail.body.data.actions).toMatchObject({
      start: false,
      end: true,
      markAttendance: true,
    });
    expect(detail.body.data.roster.counts.boarded).toBe(1);

    const sos = await post(driver, "/api/alerts/sos", {
      clientRequestId: randomUUID(),
      tripId: myTrip,
    });
    expect(sos.status).toBe(201);
    expect(
      (
        await post(otherDriver, "/api/alerts/sos", {
          clientRequestId: randomUUID(),
          tripId: myTrip,
        })
      ).status,
    ).toBe(403);

    expect((await post(otherDriver, `/api/trips/${myTrip}/end`)).status).toBe(
      403,
    );
    const ended = await post(driver, `/api/trips/${myTrip}/end`);
    expect(ended.status).toBe(200);
    expect(ended.body.data.status).toBe("COMPLETED");
  });
});
