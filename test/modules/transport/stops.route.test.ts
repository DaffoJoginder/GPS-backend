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
  seedStop,
  seedUser,
} from "../../helpers/fixtures.js";

let db: Knex;
let orgId: string;
let siteA: string;
let siteB: string;
let admin: string;
let siteAdmin: string;
let driver: string;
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
  await seedUser(db, orgId, {
    email: "driver@alpha.test",
    roles: [{ role: "driver" }],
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
  method: "post" | "patch" | "delete",
  token: string,
  path: string,
  body?: object,
) => request(app())[method](path).set(bearer(token)).send(body);

const gate = {
  name: "Main Gate",
  landmark: "Opposite park",
  latitude: 28.61,
  longitude: 77.21,
  radiusMeters: 150,
};

describe("GET /api/stops", () => {
  it("lists the organisation's stops with site and route count; filters and searches", async () => {
    const other = await seedOrg(db, "beta");
    await seedStop(db, other, await seedSite(db, other, "Z"), "Other org");
    const s1 = await seedStop(db, orgId, siteA, "Alpha Gate");
    const s2 = await seedStop(db, orgId, siteA, "Beta Corner");
    await seedStop(db, orgId, siteB, "Canal Road");
    await seedRoute(db, orgId, siteA, "R1", [
      [s1, "07:00"],
      [s2, "07:20"],
    ]);

    const res = await get(admin, "/api/stops");
    expect(res.status).toBe(200);
    expect(res.body.meta.total).toBe(3);
    expect(res.body.data[0]).toMatchObject({
      id: s1,
      name: "Alpha Gate",
      site: { id: siteA, name: "Site A" },
      radiusMeters: 100,
      routeCount: 1,
    });
    expect(
      (await get(admin, `/api/stops?siteId=${siteB}`)).body.data.map(
        (s: { name: string }) => s.name,
      ),
    ).toEqual(["Canal Road"]);
    expect((await get(admin, "/api/stops?search=corner")).body.meta.total).toBe(
      1,
    );
  });

  it("shows a SITE-scoped admin only their sites' stops", async () => {
    await seedStop(db, orgId, siteA, "A stop");
    await seedStop(db, orgId, siteB, "B stop");
    const res = await get(siteAdmin, "/api/stops");
    expect(res.body.data.map((s: { name: string }) => s.name)).toEqual([
      "A stop",
    ]);
  });

  it("needs stop.view", async () => {
    const res = await get(driver, "/api/stops");
    expect(res.status).toBe(403);
    expect(res.body.error.messageKey).toBe("auth.forbidden");
  });
});

describe("POST /api/stops", () => {
  it("creates a stop", async () => {
    const res = await send("post", admin, "/api/stops", {
      ...gate,
      siteId: siteA,
    });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      name: "Main Gate",
      landmark: "Opposite park",
      latitude: 28.61,
      longitude: 77.21,
      radiusMeters: 150,
      site: { id: siteA },
      routeCount: 0,
      routes: [],
    });
  });

  it("validates coordinates and the 10–2000 m radius", async () => {
    for (const bad of [
      { ...gate, siteId: siteA, radiusMeters: 5 },
      { ...gate, siteId: siteA, radiusMeters: 2001 },
      { ...gate, siteId: siteA, latitude: 91 },
      { ...gate, siteId: siteA, longitude: -181 },
      { ...gate, siteId: "nope" },
      { ...gate, siteId: siteA, name: "" },
    ]) {
      const res = await send("post", admin, "/api/stops", bad);
      expect(res.status).toBe(400);
      expect(res.body.error.messageKey).toBe("transport.invalidRequest");
    }
  });

  it("keeps a SITE-scoped admin to their sites and refuses other organisations' sites", async () => {
    const out = await send("post", siteAdmin, "/api/stops", {
      ...gate,
      siteId: siteB,
    });
    expect(out.status).toBe(403);
    expect(out.body.error.messageKey).toBe("access.scopeOutOfBounds");
    const other = await seedSite(db, await seedOrg(db, "beta"), "Z");
    const foreign = await send("post", admin, "/api/stops", {
      ...gate,
      siteId: other,
    });
    expect(foreign.status).toBe(404);
    expect(foreign.body.error.messageKey).toBe("site.notFound");
  });
});

describe("GET/PATCH/DELETE /api/stops/:id", () => {
  it("reads a stop with the routes it is on", async () => {
    const s1 = await seedStop(db, orgId, siteA, "One");
    const s2 = await seedStop(db, orgId, siteA, "Two");
    const route = await seedRoute(db, orgId, siteA, "R9", [
      [s1, "07:00"],
      [s2, "07:30"],
    ]);
    const res = await get(siteAdmin, `/api/stops/${s1}`);
    expect(res.status).toBe(200);
    expect(res.body.data.routes).toEqual([
      { id: route, code: "R9", name: "Route R9" },
    ]);
  });

  it("hides other organisations' stops and refuses out-of-scope ones", async () => {
    const other = await seedOrg(db, "beta");
    const foreign = await seedStop(
      db,
      other,
      await seedSite(db, other, "Z"),
      "X",
    );
    expect((await get(admin, `/api/stops/${foreign}`)).status).toBe(404);
    expect((await get(admin, "/api/stops/not-a-uuid")).status).toBe(404);
    const atB = await seedStop(db, orgId, siteB, "B");
    const res = await get(siteAdmin, `/api/stops/${atB}`);
    expect(res.status).toBe(403);
    expect(
      (await send("patch", siteAdmin, `/api/stops/${atB}`, { name: "x" }))
        .status,
    ).toBe(403);
  });

  it("edits a stop; the site is fixed", async () => {
    const stop = await seedStop(db, orgId, siteA, "Old");
    const res = await send("patch", admin, `/api/stops/${stop}`, {
      name: "New",
      landmark: "",
      radiusMeters: 300,
    });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      name: "New",
      landmark: null,
      radiusMeters: 300,
    });
    const move = await send("patch", admin, `/api/stops/${stop}`, {
      siteId: siteB,
    });
    expect(move.status).toBe(400);
  });

  it("deletes a stop only when no route uses it", async () => {
    const s1 = await seedStop(db, orgId, siteA, "One");
    const s2 = await seedStop(db, orgId, siteA, "Two");
    const free = await seedStop(db, orgId, siteA, "Free");
    await seedRoute(db, orgId, siteA, "R1", [
      [s1, "07:00"],
      [s2, "07:30"],
    ]);
    const used = await send("delete", admin, `/api/stops/${s1}`);
    expect(used.status).toBe(409);
    expect(used.body.error).toMatchObject({
      messageKey: "transport.stopInUse",
      routes: 1,
    });
    expect((await send("delete", admin, `/api/stops/${free}`)).status).toBe(
      204,
    );
    expect((await get(admin, `/api/stops/${free}`)).status).toBe(404);
  });
});
