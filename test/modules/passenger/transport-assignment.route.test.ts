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
  seedPassenger,
  seedRoute,
  seedSite,
  seedStop,
  seedUser,
} from "../../helpers/fixtures.js";

let db: Knex;
let orgId: string;
let siteA: string;
let siteB: string;
let admin: string;
let siteAdmin: string;
let passenger: string;
let pickup: string;
let drop: string;
let gate: string;
let school: string;
let corner: string;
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
    roles: [{ role: "site_admin", scope: "SITE", siteIds: [siteB] }],
  });
  admin = (await login(app(), "alpha", "admin@alpha.test")).accessToken;
  siteAdmin = (await login(app(), "alpha", "site@alpha.test")).accessToken;
  gate = await seedStop(db, orgId, siteA, "Gate");
  school = await seedStop(db, orgId, siteA, "School");
  corner = await seedStop(db, orgId, siteA, "Corner");
  pickup = await seedRoute(db, orgId, siteA, "P1", [
    [gate, "07:00"],
    [school, "07:30"],
  ]);
  drop = await seedRoute(
    db,
    orgId,
    siteA,
    "D1",
    [
      [school, "14:00"],
      [corner, "14:30"],
    ],
    { direction: "DROP", shift: "AFTERNOON" },
  );
  passenger = await seedPassenger(db, orgId, siteA, "A1");
  await send("post", admin, `/api/passengers/${passenger}/guardians`, {
    name: "Meera",
    phone: "+919810000001",
    relation: "MOTHER",
  });
});
afterEach(() => cleanDb(db));
afterAll(() => closeTestDb(db));

const get = (token: string, path: string) =>
  request(app()).get(path).set(bearer(token));
function send(
  method: "post" | "put" | "delete",
  token: string,
  path: string,
  body?: object,
) {
  return request(app())[method](path).set(bearer(token)).send(body);
}
const assign = (body: object, token = admin, id = passenger) =>
  send("put", token, `/api/passengers/${id}/transport`, body);

describe("PUT /api/passengers/:id/transport", () => {
  it("assigns pick-up and drop legs and keeps the history", async () => {
    const res = await assign({
      pickupRouteId: pickup,
      pickupStopId: gate,
      dropRouteId: drop,
      dropStopId: corner,
      validFrom: "2026-11-01",
    });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      pickup: {
        routeId: pickup,
        routeCode: "P1",
        stopId: gate,
        stopName: "Gate",
      },
      drop: {
        routeId: drop,
        routeCode: "D1",
        stopId: corner,
        stopName: "Corner",
      },
      validFrom: "2026-11-01",
      validTo: null,
    });
    const change = await assign({
      pickupRouteId: pickup,
      pickupStopId: school,
      validFrom: "2026-11-20",
    });
    expect(change.status).toBe(200);
    const view = await get(admin, `/api/passengers/${passenger}/transport`);
    expect(view.body.data.current).toMatchObject({
      pickup: { stopId: school },
      drop: null,
      validFrom: "2026-11-20",
    });
    expect(
      view.body.data.history.map(
        (h: { validFrom: string; validTo: string | null }) => [
          h.validFrom,
          h.validTo,
        ],
      ),
    ).toEqual([
      ["2026-11-20", null],
      ["2026-11-01", "2026-11-19"],
    ]);
  });

  it("needs the stop on the route, the route at the passenger's site and in the organisation", async () => {
    const notOnRoute = await assign({
      pickupRouteId: pickup,
      pickupStopId: corner,
      validFrom: "2026-11-01",
    });
    expect(notOnRoute.status).toBe(400);
    expect(notOnRoute.body.error).toMatchObject({
      messageKey: "passenger.stopNotOnRoute",
      field: "pickup",
    });
    const bStop = await seedStop(db, orgId, siteB, "B gate");
    const bRoute = await seedRoute(db, orgId, siteB, "B1", [
      [bStop, "07:00"],
      [await seedStop(db, orgId, siteB, "B school"), "07:20"],
    ]);
    const wrongSite = await assign({
      dropRouteId: bRoute,
      dropStopId: bStop,
      validFrom: "2026-11-01",
    });
    expect(wrongSite.status).toBe(400);
    expect(wrongSite.body.error).toMatchObject({
      messageKey: "passenger.routeWrongSite",
      field: "drop",
    });
    const other = await seedOrg(db, "beta");
    const zSite = await seedSite(db, other, "Z");
    const zStop = await seedStop(db, other, zSite, "z");
    const foreign = await seedRoute(db, other, zSite, "Z1", [[zStop, "07:00"]]);
    const res = await assign({
      pickupRouteId: foreign,
      pickupStopId: zStop,
      validFrom: "2026-11-01",
    });
    expect(res.status).toBe(404);
    expect(res.body.error.messageKey).toBe("transport.routeNotFound");
  });

  it("validates legs and dates", async () => {
    for (const bad of [
      { validFrom: "2026-11-01" },
      { pickupRouteId: pickup, validFrom: "2026-11-01" },
      {
        pickupRouteId: pickup,
        pickupStopId: gate,
        validFrom: "2026-11-02",
        validTo: "2026-11-01",
      },
    ]) {
      const res = await assign(bad);
      expect(res.status).toBe(400);
      expect(res.body.error.messageKey).toBe("passenger.invalidRequest");
    }
  });

  it("enforces SITE scope on the passenger (review: assignment ignored scope)", async () => {
    const res = await assign(
      { pickupRouteId: pickup, pickupStopId: gate, validFrom: "2026-11-01" },
      siteAdmin,
    );
    expect(res.status).toBe(403);
    expect(res.body.error.messageKey).toBe("access.scopeOutOfBounds");
  });

  it("needs a guardian who receives alerts, and an active passenger", async () => {
    const lone = await seedPassenger(db, orgId, siteA, "A2");
    const res = await assign(
      { pickupRouteId: pickup, pickupStopId: gate, validFrom: "2026-11-01" },
      admin,
      lone,
    );
    expect(res.status).toBe(409);
    expect(res.body.error.messageKey).toBe("passenger.guardianAlertsRequired");
    await db("passengers").where({ id: passenger }).update({ status: "LEFT" });
    const left = await assign({
      pickupRouteId: pickup,
      pickupStopId: gate,
      validFrom: "2026-11-01",
    });
    expect(left.status).toBe(409);
    expect(left.body.error.messageKey).toBe("passenger.left");
  });
});

describe("DELETE /api/passengers/:id/transport", () => {
  it("ends the current assignment", async () => {
    await assign({
      pickupRouteId: pickup,
      pickupStopId: gate,
      validFrom: "2026-11-01",
    });
    expect(
      (await send("delete", admin, `/api/passengers/${passenger}/transport`))
        .status,
    ).toBe(204);
    const view = await get(admin, `/api/passengers/${passenger}/transport`);
    expect(view.body.data.current).toBeNull();
    expect(view.body.data.history).toHaveLength(1);
    const again = await send(
      "delete",
      admin,
      `/api/passengers/${passenger}/transport`,
    );
    expect(again.status).toBe(404);
    expect(again.body.error.messageKey).toBe("passenger.transportNotFound");
  });
});
