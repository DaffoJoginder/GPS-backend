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
import { addDays, dateInZone } from "../../../src/modules/transport/index.js";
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
let site: string;
let parent: string;
let otherParent: string;
let driver: string;
let attendant: string;
let foreignParent: string;
let child: string;
let otherChild: string;
let foreignChild: string;
let trip: string;
let pastTrip: string;
let bus: string;
let gate: string;
const app = () => createApp({ db, geocoder: new FakeGeocoder() });
const today = () => dateInZone(new Date(), "Asia/Kolkata");

async function seedParent(org: string, phone: string): Promise<string> {
  return seedUser(db, org, {
    email: null,
    phone,
    name: `Parent ${phone.slice(-2)}`,
    persona: "rider",
    password: null,
    roles: [{ role: "parent" }],
  });
}

async function link(org: string, passengerId: string, userId: string) {
  await db("passenger_guardians").insert({
    organization_id: org,
    passenger_id: passengerId,
    user_id: userId,
    relation: "MOTHER",
    is_primary: true,
    receives_alerts: true,
  });
}

beforeAll(async () => {
  db = await openTestDb();
});
beforeEach(async () => {
  orgId = await seedOrg(db, "alpha", { timezone: "Asia/Kolkata" });
  site = await seedSite(db, orgId, "A");
  const mom = await seedParent(orgId, "+919811111101");
  const otherMom = await seedParent(orgId, "+919811111102");
  const driverUser = await seedUser(db, orgId, {
    email: "driver@alpha.test",
    persona: "driver",
    roles: [{ role: "driver" }],
  });
  await seedUser(db, orgId, {
    email: "att@alpha.test",
    persona: "attendant",
    roles: [{ role: "attendant" }],
  });
  gate = await seedStop(db, orgId, site, "Gate");
  const school = await seedStop(db, orgId, site, "School");
  const route = await seedRoute(db, orgId, site, "R1", [
    [gate, "07:00"],
    [school, "07:30"],
  ]);
  bus = await seedVehicle(db, orgId, "KA01", { site_id: site });
  const staff = await seedStaff(db, orgId, "+919800000001", {
    user_id: driverUser,
    name: "Ravi Driver",
  });
  const soon = new Date(Date.now() + 10 * 60_000);
  trip = await seedTrip(db, orgId, site, route, {
    trip_date: today(),
    vehicle_id: bus,
    driver_staff_id: staff,
    planned_start: soon,
    planned_end: new Date(soon.getTime() + 3_600_000),
  });
  pastTrip = await seedTrip(db, orgId, site, route, {
    trip_date: addDays(today(), -1),
    status: "COMPLETED",
    vehicle_id: bus,
    driver_staff_id: staff,
    planned_start: new Date(Date.now() - 86_400_000),
    planned_end: new Date(Date.now() - 82_800_000),
    started_at: new Date(Date.now() - 86_400_000),
    ended_at: new Date(Date.now() - 82_800_000),
  });
  for (const t of [trip, pastTrip]) {
    for (const [i, stopId] of [gate, school].entries()) {
      await db("trip_stop_events").insert({
        organization_id: orgId,
        trip_id: t,
        stop_id: stopId,
        sequence: i + 1,
        scheduled_at: soon,
        status: t === pastTrip ? "DEPARTED" : "PENDING",
      });
    }
  }
  child = await seedPassenger(db, orgId, site, "C1", {
    first_name: "Asha",
    profile: { grade: "5" },
  });
  otherChild = await seedPassenger(db, orgId, site, "C2", {
    first_name: "Bala",
  });
  for (const p of [child, otherChild]) {
    await db("passenger_transport").insert({
      organization_id: orgId,
      passenger_id: p,
      pickup_route_id: route,
      pickup_stop_id: gate,
      valid_from: addDays(today(), -10),
    });
  }
  await link(orgId, child, mom);
  await link(orgId, otherChild, otherMom);
  await db("trip_attendance").insert({
    organization_id: orgId,
    trip_id: pastTrip,
    passenger_id: child,
    stop_id: gate,
    event: "BOARDED",
    marked_at: new Date(Date.now() - 85_000_000),
  });

  const beta = await seedOrg(db, "beta", { timezone: "Asia/Kolkata" });
  const betaSite = await seedSite(db, beta, "B");
  foreignChild = await seedPassenger(db, beta, betaSite, "F1");
  const betaMom = await seedParent(beta, "+919811111101");
  await link(beta, foreignChild, betaMom);

  parent = (await otpLogin(app(), "alpha", "+919811111101")).accessToken;
  otherParent = (await otpLogin(app(), "alpha", "+919811111102")).accessToken;
  foreignParent = (await otpLogin(app(), "beta", "+919811111101")).accessToken;
  driver = (await login(app(), "alpha", "driver@alpha.test")).accessToken;
  attendant = (await login(app(), "alpha", "att@alpha.test")).accessToken;
});
afterEach(() => cleanDb(db));
afterAll(() => closeTestDb(db));

const get = (token: string, path: string) =>
  request(app()).get(path).set(bearer(token));

async function startTrip() {
  await db("trips")
    .where({ id: trip })
    .update({ status: "IN_PROGRESS", started_at: new Date() });
  await db("vehicle_live_status").insert({
    vehicle_id: bus,
    organization_id: orgId,
    lat: 28.61,
    lng: 77.2,
    speed_kmph: 25,
    movement_state: "MOVING",
    recorded_at: new Date(),
    trip_id: trip,
  });
}

describe("GET /api/parent/children", () => {
  it("lists only the caller's own children with their current trip", async () => {
    const res = await get(parent, "/api/parent/children");
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0]).toMatchObject({
      id: child,
      name: "Asha",
      profile: { grade: "5" },
      pickup: { routeCode: "R1", stopName: "Gate" },
      drop: null,
      trip: {
        id: trip,
        status: "SCHEDULED",
        progress: { reached: 0, total: 2 },
        childStopId: gate,
      },
    });
    const other = await get(otherParent, "/api/parent/children");
    expect(other.body.data.map((c: { id: string }) => c.id)).toEqual([
      otherChild,
    ]);
    // Same phone in another organisation: only that organisation's child.
    const foreign = await get(foreignParent, "/api/parent/children");
    expect(foreign.body.data.map((c: { id: string }) => c.id)).toEqual([
      foreignChild,
    ]);
    expect((await get(driver, "/api/parent/children")).body.data).toEqual([]);
  });
});

describe("guardian-created parents", () => {
  it("can use the portal (they hold the Parent role: review fix)", async () => {
    await seedUser(db, orgId, {
      email: "admin@alpha.test",
      roles: [{ role: "org_admin" }],
    });
    const admin = (await login(app(), "alpha", "admin@alpha.test")).accessToken;
    const added = await request(app())
      .post(`/api/passengers/${otherChild}/guardians`)
      .set(bearer(admin))
      .send({ name: "Dad", phone: "+919811111199", relation: "FATHER" });
    expect(added.status).toBe(201);
    const dad = (await otpLogin(app(), "alpha", "+919811111199")).accessToken;
    const res = await get(dad, "/api/parent/children");
    expect(res.status).toBe(200);
    expect(res.body.data.map((c: { id: string }) => c.id)).toEqual([
      otherChild,
    ]);
    expect(
      (await get(dad, `/api/parent/children/${otherChild}/history`)).status,
    ).toBe(200);
  });
});

describe("GET /api/parent/children/:id", () => {
  it("shows the trip's stops with the child's stop and hides the driver's phone by default", async () => {
    const res = await get(parent, `/api/parent/children/${child}`);
    expect(res.status).toBe(200);
    expect(res.body.data.stops).toMatchObject([
      { name: "Gate", isChildStop: true, status: "PENDING" },
      { name: "School", isChildStop: false },
    ]);
    expect(res.body.data.driver).toEqual({ name: "Ravi Driver", phone: null });
  });

  it("shows the driver's phone only where the effective setting allows it", async () => {
    await db("organizations")
      .where({ id: orgId })
      .update({ default_settings: { showDriverPhone: true } });
    const orgOn = await get(parent, `/api/parent/children/${child}`);
    expect(orgOn.body.data.driver.phone).toBe("+919800000001");
    await db("sites")
      .where({ id: site })
      .update({ settings: { showDriverPhone: false } });
    const siteOff = await get(parent, `/api/parent/children/${child}`);
    expect(siteOff.body.data.driver.phone).toBeNull();
    await db("organizations")
      .where({ id: orgId })
      .update({ default_settings: { showDriverPhone: false } });
    await db("sites")
      .where({ id: site })
      .update({ settings: { showDriverPhone: true } });
    const siteOn = await get(parent, `/api/parent/children/${child}`);
    expect(siteOn.body.data.driver.phone).toBe("+919800000001");
  });

  it("answers 404 for another parent's child, an unknown id and another organisation's child", async () => {
    for (const [token, id] of [
      [parent, otherChild],
      [parent, foreignChild],
      [foreignParent, child],
      [driver, child],
      [parent, "00000000-0000-4000-8000-000000000000"],
      [parent, "nope"],
    ]) {
      const res = await get(token, `/api/parent/children/${id}`);
      expect(res.status).toBe(404);
      expect(res.body.error.messageKey).toBe("parent.childNotFound");
    }
  });

  it("is refused to accounts without trip.view.own", async () => {
    await seedUser(db, orgId, {
      email: "vm@alpha.test",
      roles: [{ role: "transport_manager" }],
    });
    const tm = (await login(app(), "alpha", "vm@alpha.test")).accessToken;
    expect((await get(tm, "/api/parent/children")).status).toBe(403);
  });
});

describe("GET /api/parent/children/:id/live", () => {
  it("gives the vehicle position only while the child's trip is in progress", async () => {
    const before = await get(parent, `/api/parent/children/${child}/live`);
    expect(before.status).toBe(409);
    expect(before.body.error.messageKey).toBe("parent.tripNotInProgress");

    await startTrip();
    const during = await get(parent, `/api/parent/children/${child}/live`);
    expect(during.status).toBe(200);
    expect(during.body.data).toMatchObject({
      tripId: trip,
      vehicleId: bus,
      registrationNumber: "KA01",
      position: { lat: 28.61, lng: 77.2 },
      progress: { reached: 0, total: 2, nextStopName: "Gate" },
    });
    // Phase 7's own tracking API and rooms agree for the parent.
    expect(
      (await get(parent, `/api/tracking/vehicles/${bus}/live`)).status,
    ).toBe(200);
    // Another parent whose child rides the same route also sees it; another org's parent can't.
    expect(
      (await get(otherParent, `/api/parent/children/${otherChild}/live`))
        .status,
    ).toBe(200);
    expect(
      (await get(foreignParent, `/api/parent/children/${child}/live`)).status,
    ).toBe(404);

    await db("trips")
      .where({ id: trip })
      .update({ status: "COMPLETED", ended_at: new Date() });
    const after = await get(parent, `/api/parent/children/${child}/live`);
    expect(after.status).toBe(409);
    expect(
      (await get(parent, `/api/tracking/vehicles/${bus}/live`)).status,
    ).toBe(403);
  });

  it("needs tracking.live.own", async () => {
    await startTrip();
    const res = await get(attendant, `/api/parent/children/${child}/live`);
    expect(res.status).toBe(403);
  });
});

describe("GET /api/parent/children/:id/history", () => {
  it("lists the child's recent finished trips with their boarding marks", async () => {
    const res = await get(parent, `/api/parent/children/${child}/history`);
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0]).toMatchObject({
      id: pastTrip,
      status: "COMPLETED",
      progress: { reached: 2, total: 2 },
      attendance: [{ event: "BOARDED" }],
    });
    const other = await get(
      otherParent,
      `/api/parent/children/${otherChild}/history`,
    );
    expect(other.body.data[0].attendance).toEqual([]);
  });

  it("validates the window and hides other children", async () => {
    expect(
      (await get(parent, `/api/parent/children/${child}/history?days=0`))
        .status,
    ).toBe(400);
    expect(
      (await get(parent, `/api/parent/children/${child}/history?days=31`))
        .status,
    ).toBe(400);
    expect(
      (await get(parent, `/api/parent/children/${otherChild}/history`)).status,
    ).toBe(404);
  });
});
