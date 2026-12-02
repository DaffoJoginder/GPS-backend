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
  admin = (await login(app(), "alpha", "admin@alpha.test")).accessToken;
  siteAdmin = (await login(app(), "alpha", "site@alpha.test")).accessToken;
});
afterEach(() => cleanDb(db));
afterAll(() => closeTestDb(db));

const get = (token: string, path: string) =>
  request(app()).get(path).set(bearer(token));
const send = (
  method: "post" | "patch" | "delete" | "put",
  token: string,
  path: string,
  body?: object,
) => request(app())[method](path).set(bearer(token)).send(body);

const newRoute = (fields: object = {}) => ({
  siteId: siteA,
  code: "r-1",
  name: "North loop",
  shift: "MORNING",
  direction: "PICKUP",
  daysOfWeek: [5, 1, 1, 2],
  ...fields,
});

describe("POST /api/routes", () => {
  it("creates a route with an upper-case code and sorted weekdays", async () => {
    const vehicle = await seedVehicle(db, orgId, "KA01", { site_id: siteA });
    const res = await send(
      "post",
      admin,
      "/api/routes",
      newRoute({ defaultVehicleId: vehicle }),
    );
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      code: "R-1",
      name: "North loop",
      daysOfWeek: [1, 2, 5],
      active: true,
      // Stop times are wall-clock in the site's zone, so the site carries it.
      site: { id: siteA, name: "Site A", timezone: "Asia/Kolkata" },
      defaultVehicle: { id: vehicle, registrationNumber: "KA01" },
      stopCount: 0,
      startTime: null,
      stops: [],
    });
    const dup = await send("post", admin, "/api/routes", newRoute());
    expect(dup.status).toBe(409);
    expect(dup.body.error.messageKey).toBe("transport.routeCodeTaken");
    // The same code is fine at another site.
    expect(
      (await send("post", admin, "/api/routes", newRoute({ siteId: siteB })))
        .status,
    ).toBe(201);
  });

  it("validates the body", async () => {
    for (const bad of [
      newRoute({ code: "bad code!" }),
      newRoute({ shift: "NIGHT" }),
      newRoute({ direction: "BOTH" }),
      newRoute({ daysOfWeek: [] }),
      newRoute({ daysOfWeek: [7] }),
    ]) {
      const res = await send("post", admin, "/api/routes", bad);
      expect(res.status).toBe(400);
      expect(res.body.error.messageKey).toBe("transport.invalidRequest");
    }
  });

  it("refuses a default vehicle from another site or organisation", async () => {
    const atB = await seedVehicle(db, orgId, "KB01", { site_id: siteB });
    const wrong = await send(
      "post",
      admin,
      "/api/routes",
      newRoute({ defaultVehicleId: atB }),
    );
    expect(wrong.status).toBe(400);
    expect(wrong.body.error.messageKey).toBe("transport.vehicleWrongSite");
    const foreign = await seedVehicle(db, await seedOrg(db, "beta"), "ZZ01");
    const other = await send(
      "post",
      admin,
      "/api/routes",
      newRoute({ defaultVehicleId: foreign }),
    );
    expect(other.status).toBe(404);
    expect(other.body.error.messageKey).toBe("fleet.vehicleNotFound");
    // A site-less vehicle may serve any site.
    const shared = await seedVehicle(db, orgId, "KS01");
    expect(
      (
        await send(
          "post",
          admin,
          "/api/routes",
          newRoute({ defaultVehicleId: shared }),
        )
      ).status,
    ).toBe(201);
  });

  it("keeps a SITE-scoped admin to their sites", async () => {
    const res = await send(
      "post",
      siteAdmin,
      "/api/routes",
      newRoute({ siteId: siteB }),
    );
    expect(res.status).toBe(403);
    expect(res.body.error.messageKey).toBe("access.scopeOutOfBounds");
  });
});

describe("GET /api/routes", () => {
  it("lists with stop summary; filters by shift, direction, active and site scope", async () => {
    const s1 = await seedStop(db, orgId, siteA, "One");
    const s2 = await seedStop(db, orgId, siteA, "Two");
    await seedRoute(db, orgId, siteA, "A1", [
      [s1, "07:00"],
      [s2, "07:40"],
    ]);
    await seedRoute(db, orgId, siteA, "A2", [], {
      shift: "AFTERNOON",
      direction: "DROP",
      active: false,
    });
    await seedRoute(db, orgId, siteB, "B1");
    await seedRoute(db, await seedOrg(db, "beta"), siteB, "X1").catch(
      () => undefined,
    );

    const all = await get(admin, "/api/routes");
    expect(all.body.meta.total).toBe(3);
    expect(all.body.data[0]).toMatchObject({
      code: "A1",
      stopCount: 2,
      startTime: "07:00",
      endTime: "07:40",
    });
    expect(
      (await get(admin, "/api/routes?shift=AFTERNOON")).body.data[0].code,
    ).toBe("A2");
    expect(
      (await get(admin, "/api/routes?direction=DROP")).body.meta.total,
    ).toBe(1);
    expect((await get(admin, "/api/routes?active=true")).body.meta.total).toBe(
      2,
    );
    const scoped = await get(siteAdmin, "/api/routes");
    expect(scoped.body.data.map((r: { code: string }) => r.code)).toEqual([
      "A1",
      "A2",
    ]);
  });

  it("hides other organisations' routes and refuses out-of-scope ones", async () => {
    const other = await seedOrg(db, "beta");
    const foreign = await seedRoute(
      db,
      other,
      await seedSite(db, other, "Z"),
      "Z1",
    );
    expect((await get(admin, `/api/routes/${foreign}`)).status).toBe(404);
    const atB = await seedRoute(db, orgId, siteB, "B1");
    expect((await get(siteAdmin, `/api/routes/${atB}`)).status).toBe(403);
  });
});

describe("PUT /api/routes/:id/stops", () => {
  let route: string;
  let s1: string;
  let s2: string;
  let s3: string;
  beforeEach(async () => {
    route = await seedRoute(db, orgId, siteA, "R1");
    s1 = await seedStop(db, orgId, siteA, "One");
    s2 = await seedStop(db, orgId, siteA, "Two");
    s3 = await seedStop(db, orgId, siteA, "Three");
  });
  const put = (stops: object[], token = admin) =>
    send("put", token, `/api/routes/${route}/stops`, { stops });

  it("replaces the ordered stop list (array order = sequence)", async () => {
    const first = await put([
      { stopId: s1, scheduledTime: "07:00" },
      { stopId: s2, scheduledTime: "07:15" },
      { stopId: s3, scheduledTime: "07:30" },
    ]);
    expect(first.status).toBe(200);
    expect(
      first.body.data.stops.map((s: { name: string; sequence: number }) => [
        s.name,
        s.sequence,
      ]),
    ).toEqual([
      ["One", 1],
      ["Two", 2],
      ["Three", 3],
    ]);
    const reordered = await put([
      { stopId: s3, scheduledTime: "06:50" },
      { stopId: s1, scheduledTime: "07:05" },
    ]);
    expect(reordered.status).toBe(200);
    expect(reordered.body.data).toMatchObject({
      stopCount: 2,
      startTime: "06:50",
      endTime: "07:05",
    });
    expect(
      reordered.body.data.stops.map((s: { stopId: string }) => s.stopId),
    ).toEqual([s3, s1]);
  });

  it("refuses bad lists with the offending index and keeps the old list", async () => {
    await put([
      { stopId: s1, scheduledTime: "07:00" },
      { stopId: s2, scheduledTime: "07:15" },
    ]);
    const atB = await seedStop(db, orgId, siteB, "B");
    const foreignOrg = await seedOrg(db, "beta");
    const foreign = await seedStop(
      db,
      foreignOrg,
      await seedSite(db, foreignOrg, "Z"),
      "Z",
    );
    const cases: [object[], number, string, number | undefined][] = [
      [
        [{ stopId: s1, scheduledTime: "07:00" }],
        400,
        "transport.routeNeedsTwoStops",
        undefined,
      ],
      [
        [
          { stopId: s1, scheduledTime: "07:00" },
          { stopId: s2, scheduledTime: "07:00" },
        ],
        400,
        "transport.routeStopTimesNotIncreasing",
        1,
      ],
      [
        [
          { stopId: s1, scheduledTime: "07:00" },
          { stopId: s1, scheduledTime: "07:10" },
        ],
        400,
        "transport.routeStopDuplicate",
        1,
      ],
      [
        [
          { stopId: s1, scheduledTime: "07:00" },
          { stopId: atB, scheduledTime: "07:10" },
        ],
        400,
        "transport.stopWrongSite",
        1,
      ],
      [
        [
          { stopId: foreign, scheduledTime: "07:00" },
          { stopId: s1, scheduledTime: "07:10" },
        ],
        404,
        "transport.stopNotFound",
        0,
      ],
    ];
    for (const [stops, status, key, index] of cases) {
      const res = await put(stops);
      expect(res.status).toBe(status);
      expect(res.body.error.messageKey).toBe(key);
      if (index !== undefined) expect(res.body.error.index).toBe(index);
    }
    expect((await put([{ stopId: s1, scheduledTime: "25:00" }])).status).toBe(
      400,
    );
    const detail = await get(admin, `/api/routes/${route}`);
    expect(
      detail.body.data.stops.map((s: { stopId: string }) => s.stopId),
    ).toEqual([s1, s2]);
  });

  it("keeps stops that riders are assigned to", async () => {
    await put([
      { stopId: s1, scheduledTime: "07:00" },
      { stopId: s2, scheduledTime: "07:15" },
    ]);
    const rider = await seedPassenger(db, orgId, siteA, "P1");
    await db("passenger_transport").insert({
      organization_id: orgId,
      passenger_id: rider,
      pickup_route_id: route,
      pickup_stop_id: s1,
      valid_from: "2026-01-01",
    });
    expect(
      (await get(admin, `/api/routes/${route}`)).body.data.stops[0]
        .assignedPassengers,
    ).toBe(1);
    const res = await put([
      { stopId: s2, scheduledTime: "07:00" },
      { stopId: s3, scheduledTime: "07:15" },
    ]);
    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({
      messageKey: "transport.routeStopAssigned",
      stopId: s1,
      passengers: 1,
    });
  });

  it("refuses overlapping windows for the same default vehicle", async () => {
    const vehicle = await seedVehicle(db, orgId, "KA01", { site_id: siteA });
    await seedRoute(
      db,
      orgId,
      siteA,
      "R2",
      [
        [s2, "07:20"],
        [s3, "08:00"],
      ],
      { default_vehicle_id: vehicle, days_of_week: [1, 2] },
    );
    await db("routes")
      .where({ id: route })
      .update({ default_vehicle_id: vehicle, days_of_week: [2, 3] });
    const clash = await put([
      { stopId: s1, scheduledTime: "07:00" },
      { stopId: s2, scheduledTime: "07:30" },
    ]);
    expect(clash.status).toBe(409);
    expect(clash.body.error).toMatchObject({
      messageKey: "transport.vehicleWindowOverlap",
      code: "R2",
    });
    expect(
      (
        await put([
          { stopId: s1, scheduledTime: "08:05" },
          { stopId: s2, scheduledTime: "08:30" },
        ])
      ).status,
    ).toBe(200);
    // An edit that brings the windows back together is refused too.
    await db("route_stops")
      .where({ route_id: route })
      .update({
        scheduled_time: db.raw("'07:' || lpad((sequence * 20)::text, 2, '0')"),
      });
    const patch = await send("patch", admin, `/api/routes/${route}`, {
      daysOfWeek: [4],
    });
    expect(patch.status).toBe(200);
    const back = await send("patch", admin, `/api/routes/${route}`, {
      daysOfWeek: [1],
    });
    expect(back.status).toBe(409);
    expect(back.body.error.messageKey).toBe("transport.vehicleWindowOverlap");
  });
});

describe("PATCH/DELETE /api/routes/:id", () => {
  it("edits fields but not the code or site", async () => {
    const route = await seedRoute(db, orgId, siteA, "R1");
    const res = await send("patch", admin, `/api/routes/${route}`, {
      name: "Renamed",
      active: false,
      daysOfWeek: [6, 0],
    });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      name: "Renamed",
      active: false,
      daysOfWeek: [0, 6],
    });
    expect(
      (await send("patch", admin, `/api/routes/${route}`, { code: "X" }))
        .status,
    ).toBe(400);
    expect(
      (await send("patch", admin, `/api/routes/${route}`, { siteId: siteB }))
        .status,
    ).toBe(400);
  });

  it("deletes a route without history (scheduled trips go with it) and refuses one that ran", async () => {
    const s1 = await seedStop(db, orgId, siteA, "One");
    const s2 = await seedStop(db, orgId, siteA, "Two");
    const fresh = await seedRoute(db, orgId, siteA, "R1", [
      [s1, "07:00"],
      [s2, "07:30"],
    ]);
    await seedTrip(db, orgId, siteA, fresh);
    expect((await send("delete", admin, `/api/routes/${fresh}`)).status).toBe(
      204,
    );
    expect(
      await db("trips").where({ route_id: fresh }).first(),
    ).toBeUndefined();

    const ran = await seedRoute(db, orgId, siteA, "R2");
    await seedTrip(db, orgId, siteA, ran, { status: "COMPLETED" });
    const res = await send("delete", admin, `/api/routes/${ran}`);
    expect(res.status).toBe(409);
    expect(res.body.error.messageKey).toBe("transport.routeInUse");
  });
});
