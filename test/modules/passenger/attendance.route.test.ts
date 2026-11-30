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

let db: Knex;
let orgId: string;
let siteA: string;
let siteB: string;
let admin: string;
let siteAdminB: string;
let driver: string;
let otherDriver: string;
let trip: string;
let gate: string;
let school: string;
let riders: string[];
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
    email: "siteb@alpha.test",
    roles: [{ role: "site_admin", scope: "SITE", siteIds: [siteB] }],
  });
  const driverUser = await seedUser(db, orgId, {
    email: "driver@alpha.test",
    roles: [{ role: "driver" }],
  });
  await seedUser(db, orgId, {
    email: "driver2@alpha.test",
    roles: [{ role: "driver" }],
  });
  admin = (await login(app(), "alpha", "admin@alpha.test")).accessToken;
  siteAdminB = (await login(app(), "alpha", "siteb@alpha.test")).accessToken;
  driver = (await login(app(), "alpha", "driver@alpha.test")).accessToken;
  otherDriver = (await login(app(), "alpha", "driver2@alpha.test")).accessToken;

  gate = await seedStop(db, orgId, siteA, "Gate");
  school = await seedStop(db, orgId, siteA, "School");
  const route = await seedRoute(db, orgId, siteA, "R1", [
    [gate, "07:00"],
    [school, "07:30"],
  ]);
  const bus = await seedVehicle(db, orgId, "KA01", {
    site_id: siteA,
    seating_capacity: 2,
  });
  const staff = await seedStaff(db, orgId, "+919800000001", {
    user_id: driverUser,
  });
  const started = new Date(Date.now() - 30 * 60_000);
  trip = await seedTrip(db, orgId, siteA, route, {
    trip_date: "2026-11-30",
    status: "IN_PROGRESS",
    vehicle_id: bus,
    driver_staff_id: staff,
    started_at: started,
  });
  for (const [i, stopId] of [gate, school].entries()) {
    await db("trip_stop_events").insert({
      organization_id: orgId,
      trip_id: trip,
      stop_id: stopId,
      sequence: i + 1,
      scheduled_at: started,
    });
  }
  riders = [];
  for (const [externalId, stopId, name] of [
    ["A1", gate, "Asha"],
    ["A2", gate, "Bala"],
    ["A3", school, "Chitra"],
  ] as const) {
    const id = await seedPassenger(db, orgId, siteA, externalId, {
      first_name: name,
    });
    riders.push(id);
    await db("passenger_transport").insert({
      organization_id: orgId,
      passenger_id: id,
      pickup_route_id: route,
      pickup_stop_id: stopId,
      valid_from: "2026-11-01",
    });
  }
  // Not on the route on the trip date.
  const later = await seedPassenger(db, orgId, siteA, "A4");
  await db("passenger_transport").insert({
    organization_id: orgId,
    passenger_id: later,
    pickup_route_id: route,
    pickup_stop_id: gate,
    valid_from: "2026-12-15",
  });
});
afterEach(() => cleanDb(db));
afterAll(() => closeTestDb(db));

const roster = (token: string) =>
  request(app()).get(`/api/trips/${trip}/roster`).set(bearer(token));
const mark = (token: string, body: object, id = trip) =>
  request(app())
    .post(`/api/trips/${id}/attendance`)
    .set(bearer(token))
    .send(body);
const batch = (token: string, marks: object[]) =>
  request(app())
    .post(`/api/trips/${trip}/attendance/batch`)
    .set(bearer(token))
    .send({ marks });

describe("GET /api/trips/:id/roster", () => {
  it("groups the trip's riders by stop with their state and capacity", async () => {
    await mark(admin, { passengerId: riders[0], event: "BOARDED" });
    await mark(admin, { passengerId: riders[2], event: "ABSENT" });
    const res = await roster(admin);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      tripId: trip,
      status: "IN_PROGRESS",
      route: { code: "R1", direction: "PICKUP" },
      seatingCapacity: 2,
      assigned: 3,
      overCapacity: true,
      counts: { boarded: 1, alighted: 0, absent: 1, pending: 1 },
    });
    expect(
      res.body.data.stops.map(
        (s: {
          name: string;
          passengers: { name: string; state: string }[];
        }) => [s.name, s.passengers.map((p) => `${p.name}:${p.state}`)],
      ),
    ).toEqual([
      ["Gate", ["Asha:BOARDED", "Bala:NONE"]],
      ["School", ["Chitra:ABSENT"]],
    ]);
  });

  it("is open to the trip's crew and site staff only — not parents, other crews or other sites", async () => {
    expect((await roster(driver)).status).toBe(200);
    expect((await roster(otherDriver)).status).toBe(403);
    expect((await roster(siteAdminB)).status).toBe(403);
    const parentUser = await seedUser(db, orgId, {
      email: null,
      phone: "+919810000009",
      password: null,
      persona: "rider",
      roles: [{ role: "parent" }],
    });
    await db("passenger_guardians").insert({
      organization_id: orgId,
      passenger_id: riders[0],
      user_id: parentUser,
      relation: "MOTHER",
    });
    const parent = (await otpLogin(app(), "alpha", "+919810000009"))
      .accessToken;
    const res = await roster(parent);
    expect(res.status).toBe(403);
    const other = await seedOrg(db, "beta");
    const zSite = await seedSite(db, other, "Z");
    const foreign = await seedTrip(
      db,
      other,
      zSite,
      await seedRoute(db, other, zSite, "Z1"),
    );
    expect(
      (
        await request(app())
          .get(`/api/trips/${foreign}/roster`)
          .set(bearer(admin))
      ).status,
    ).toBe(404);
  });
});

describe("POST /api/trips/:id/attendance", () => {
  it("records a mark once; a repeat is a duplicate, not an error", async () => {
    const first = await mark(driver, {
      passengerId: riders[0],
      event: "BOARDED",
      stopId: gate,
      latitude: 28.6,
      longitude: 77.2,
    });
    expect(first.status).toBe(201);
    expect(first.body.data).toEqual({
      passengerId: riders[0],
      event: "BOARDED",
      result: "recorded",
      messageKey: null,
      state: "BOARDED",
    });
    const again = await mark(driver, {
      passengerId: riders[0],
      event: "BOARDED",
    });
    expect(again.status).toBe(200);
    expect(again.body.data.result).toBe("duplicate");
    expect(await db("trip_attendance")).toHaveLength(1);
    expect((await db("trip_attendance").first()).marked_by).not.toBeNull();
  });

  it("follows BOARDED → ALIGHTED, ABSENT only before boarding", async () => {
    const absent = await mark(admin, {
      passengerId: riders[0],
      event: "ALIGHTED",
    });
    expect(absent.status).toBe(409);
    expect(absent.body.error.messageKey).toBe(
      "passenger.attendanceInvalidTransition",
    );
    await mark(admin, { passengerId: riders[0], event: "BOARDED" });
    expect(
      (await mark(admin, { passengerId: riders[0], event: "ABSENT" })).status,
    ).toBe(409);
    expect(
      (await mark(admin, { passengerId: riders[0], event: "ALIGHTED" })).status,
    ).toBe(201);
  });

  it("refuses marks outside the trip's time window or for riders of another site", async () => {
    const early = await mark(admin, {
      passengerId: riders[0],
      event: "BOARDED",
      at: new Date(Date.now() - 3 * 3600_000).toISOString(),
    });
    expect(early.status).toBe(409);
    expect(early.body.error.messageKey).toBe(
      "passenger.attendanceOutsideWindow",
    );
    const elsewhere = await seedPassenger(db, orgId, siteB, "B1");
    const res = await mark(admin, { passengerId: elsewhere, event: "BOARDED" });
    expect(res.status).toBe(409);
    expect(res.body.error.messageKey).toBe(
      "passenger.attendanceUnknownPassenger",
    );
  });

  it("needs a running trip, and the crew or site staff", async () => {
    await db("trips").where({ id: trip }).update({ status: "SCHEDULED" });
    const res = await mark(admin, { passengerId: riders[0], event: "BOARDED" });
    expect(res.status).toBe(409);
    expect(res.body.error.messageKey).toBe("passenger.tripNotRunning");
    await db("trips").where({ id: trip }).update({ status: "IN_PROGRESS" });
    expect(
      (await mark(otherDriver, { passengerId: riders[0], event: "BOARDED" }))
        .status,
    ).toBe(403);
    expect(
      (await mark(siteAdminB, { passengerId: riders[0], event: "BOARDED" }))
        .status,
    ).toBe(403);
  });

  it("accepts late (offline) marks after the trip ended, inside its window", async () => {
    const at = new Date(Date.now() - 10 * 60_000).toISOString();
    await db("trips")
      .where({ id: trip })
      .update({
        status: "COMPLETED",
        ended_at: new Date(Date.now() - 5 * 60_000),
      });
    const res = await mark(driver, {
      passengerId: riders[1],
      event: "BOARDED",
      at,
    });
    expect(res.status).toBe(201);
  });
});

describe("POST /api/trips/:id/attendance/batch", () => {
  it("handles batches far above the old 80-mark cap, in chunks, idempotently", async () => {
    const many: string[] = [];
    for (let i = 0; i < 400; i += 1) {
      many.push(await seedPassenger(db, orgId, siteA, `M${i}`));
    }
    const marks = many.flatMap((passengerId) => [
      { passengerId, event: "BOARDED", stopId: gate },
      { passengerId, event: "ALIGHTED", stopId: school },
    ]);
    const res = await batch(driver, marks);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      recorded: 800,
      duplicate: 0,
      rejected: 0,
    });
    expect(res.body.data.results).toHaveLength(800);
    const resend = await batch(driver, marks);
    expect(resend.body.data).toMatchObject({
      recorded: 0,
      duplicate: 800,
      rejected: 0,
    });
    expect(await db("trip_attendance")).toHaveLength(800);
  });

  it("reports per-mark outcomes in order", async () => {
    const res = await batch(admin, [
      { passengerId: riders[0], event: "BOARDED" },
      { passengerId: riders[0], event: "BOARDED" },
      { passengerId: riders[1], event: "ALIGHTED" },
      { passengerId: "00000000-0000-4000-8000-000000000000", event: "ABSENT" },
      { passengerId: riders[2], event: "ABSENT" },
    ]);
    expect(
      res.body.data.results.map(
        (r: { result: string; messageKey: string | null }) =>
          r.messageKey ? `${r.result}:${r.messageKey}` : r.result,
      ),
    ).toEqual([
      "recorded",
      "duplicate",
      "rejected:passenger.attendanceInvalidTransition",
      "rejected:passenger.attendanceUnknownPassenger",
      "recorded",
    ]);
  });

  it("applies concurrent batches for one trip consistently", async () => {
    const results = await Promise.all([
      batch(admin, [{ passengerId: riders[0], event: "BOARDED" }]),
      batch(driver, [{ passengerId: riders[0], event: "ABSENT" }]),
    ]);
    const recorded = results.flatMap((r) =>
      r.body.data.results.filter(
        (x: { result: string }) => x.result === "recorded",
      ),
    );
    expect(recorded).toHaveLength(1);
    expect(await db("trip_attendance")).toHaveLength(1);
  });

  it("validates the batch size", async () => {
    expect((await batch(admin, [])).status).toBe(400);
    const tooMany = Array.from({ length: 2001 }, () => ({
      passengerId: riders[0],
      event: "BOARDED",
    }));
    const res = await batch(admin, tooMany);
    expect(res.status).toBe(400);
    expect(res.body.error.messageKey).toBe("passenger.invalidRequest");
  });
});
