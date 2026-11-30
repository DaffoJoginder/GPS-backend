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
  seedPlan,
  seedRoute,
  seedSite,
  seedStaff,
  seedUser,
  seedVehicle,
  subscribe,
} from "../../helpers/fixtures.js";

let db: Knex;
let orgId: string;
let siteA: string;
let siteB: string;
let admin: string;
let siteAdmin: string;
let manager: string;
const geocoder = new FakeGeocoder([
  { address: "1 MG Road, Bengaluru", latitude: 12.97, longitude: 77.6 },
]);
const app = () => createApp({ db, geocoder });

beforeAll(async () => {
  db = await openTestDb();
});
beforeEach(async () => {
  geocoder.unavailable = false;
  geocoder.queries = [];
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
    email: "tm@alpha.test",
    roles: [{ role: "transport_manager" }],
  });
  admin = (await login(app(), "alpha", "admin@alpha.test")).accessToken;
  siteAdmin = (await login(app(), "alpha", "site@alpha.test")).accessToken;
  manager = (await login(app(), "alpha", "tm@alpha.test")).accessToken;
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

const newSite = {
  name: "North Campus",
  code: "NORTH",
  address: "12 Ring Road",
  latitude: 28.6,
  longitude: 77.2,
  timezone: "Asia/Kolkata",
  contacts: {
    name: "Office",
    email: "Office@North.test",
    phone: "+91 98100 00000",
  },
};

describe("GET /api/sites", () => {
  it("lists the organisation's sites with usage, filtered and searched; never another org's", async () => {
    await seedSite(db, await seedOrg(db, "beta"), "Z");
    await seedVehicle(db, orgId, "KA01A1", { site_id: siteA });
    await seedStaff(db, orgId, "+919800000001", { site_id: siteA });
    const res = await get(admin, "/api/sites");
    expect(res.status).toBe(200);
    expect(res.body.meta).toMatchObject({ total: 2, page: 1 });
    expect(res.body.data.map((s: { code: string }) => s.code)).toEqual([
      "A",
      "B",
    ]);
    expect(res.body.data[0]).toMatchObject({
      vehicleCount: 1,
      staffCount: 1,
      timezone: "Asia/Kolkata",
    });
    await db("sites").where({ id: siteB }).update({ status: "INACTIVE" });
    const inactive = await get(admin, "/api/sites?status=INACTIVE");
    expect(inactive.body.data.map((s: { id: string }) => s.id)).toEqual([
      siteB,
    ]);
    const searched = await get(admin, "/api/sites?search=site%20a");
    expect(searched.body.meta.total).toBe(1);
  });

  it("shows a SITE-scoped admin only their own sites", async () => {
    const res = await get(siteAdmin, "/api/sites");
    expect(res.body.data.map((s: { id: string }) => s.id)).toEqual([siteA]);
  });

  it("hides deleted sites and needs site.view", async () => {
    await db("sites").where({ id: siteB }).update({ deleted_at: db.fn.now() });
    expect((await get(admin, "/api/sites")).body.meta.total).toBe(1);
    await seedUser(db, orgId, {
      email: "driver@alpha.test",
      roles: [{ role: "driver" }],
    });
    const driver = (await login(app(), "alpha", "driver@alpha.test"))
      .accessToken;
    expect((await get(driver, "/api/sites")).status).toBe(403);
  });
});

describe("POST /api/sites", () => {
  it("creates a site with contacts and settings overrides", async () => {
    const res = await send("post", admin, "/api/sites", {
      ...newSite,
      settings: {
        overspeedLimitKmh: 40,
        notificationDefaults: { smsEnabled: false },
      },
    });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      name: "North Campus",
      code: "NORTH",
      status: "ACTIVE",
      latitude: 28.6,
      longitude: 77.2,
      contacts: {
        name: "Office",
        email: "office@north.test",
        phone: "+919810000000",
      },
      settings: {
        overspeedLimitKmh: 40,
        notificationDefaults: { smsEnabled: false },
      },
      effectiveSettings: {
        overspeedLimitKmh: 40,
        notificationDefaults: {
          emailEnabled: true,
          smsEnabled: false,
          pushEnabled: true,
        },
        showDriverPhone: false,
      },
      vehicleCount: 0,
    });
  });

  it("refuses a taken code (case-insensitive), but frees the code of a deleted site", async () => {
    const first = await send("post", admin, "/api/sites", newSite);
    const dup = await send("post", admin, "/api/sites", {
      ...newSite,
      code: "north",
    });
    expect(dup.status).toBe(409);
    expect(dup.body.error.messageKey).toBe("site.codeTaken");
    await db("sites")
      .where({ id: first.body.data.id })
      .update({ deleted_at: db.fn.now() });
    expect(
      (await send("post", admin, "/api/sites", { ...newSite, code: "north" }))
        .status,
    ).toBe(201);
  });

  it("validates the body", async () => {
    for (const bad of [
      { ...newSite, code: "x" },
      { ...newSite, timezone: "Mars/Olympus" },
      { ...newSite, latitude: 95 },
      { ...newSite, longitude: undefined },
      { ...newSite, address: "" },
    ]) {
      const res = await send("post", admin, "/api/sites", bad);
      expect(res.status).toBe(400);
      expect(res.body.error.messageKey).toBe("site.invalidRequest");
    }
  });

  it("is for org-wide site managers only", async () => {
    const res = await send("post", siteAdmin, "/api/sites", newSite);
    expect(res.status).toBe(403);
    expect(res.body.error.messageKey).toBe("access.scopeOutOfBounds");
    expect((await send("post", manager, "/api/sites", newSite)).status).toBe(
      403,
    );
  });

  it("enforces the plan's site limit, also against concurrent creates", async () => {
    await subscribe(db, orgId, await seedPlan(db, { max_sites: 3 }));
    const [one, two] = await Promise.all([
      send("post", admin, "/api/sites", { ...newSite, code: "N1" }),
      send("post", admin, "/api/sites", { ...newSite, code: "N2" }),
    ]);
    expect([one.status, two.status].sort()).toEqual([201, 409]);
    const refused = one.status === 409 ? one : two;
    expect(refused.body.error).toMatchObject({
      messageKey: "site.planLimit",
      limit: 3,
    });
    expect(await db("sites").where({ organization_id: orgId }).count()).toEqual(
      [{ count: "3" }],
    );
  });
});

describe("GET/PATCH/DELETE /api/sites/:id", () => {
  it("shows a site with settings that override the organisation defaults field by field", async () => {
    await db("organizations")
      .where({ id: orgId })
      .update({
        default_settings: {
          overspeedLimitKmh: 50,
          notificationDefaults: { emailEnabled: false },
          showDriverPhone: true,
        },
      });
    await db("sites")
      .where({ id: siteA })
      .update({ settings: { overspeedLimitKmh: 35 } });
    const res = await get(admin, `/api/sites/${siteA}`);
    expect(res.status).toBe(200);
    expect(res.body.data.effectiveSettings).toEqual({
      overspeedLimitKmh: 35,
      notificationDefaults: {
        emailEnabled: false,
        smsEnabled: true,
        pushEnabled: true,
      },
      showDriverPhone: true,
    });
  });

  it("returns 404 for another organisation's, a deleted or a malformed id, and 403 outside site scope", async () => {
    const other = await seedSite(db, await seedOrg(db, "beta"), "Z");
    expect((await get(admin, `/api/sites/${other}`)).status).toBe(404);
    expect((await get(admin, "/api/sites/nope")).body.error.messageKey).toBe(
      "site.notFound",
    );
    const res = await get(siteAdmin, `/api/sites/${siteB}`);
    expect(res.status).toBe(403);
    expect(res.body.error.messageKey).toBe("access.scopeOutOfBounds");
    expect(
      (await send("patch", siteAdmin, `/api/sites/${siteB}`, { name: "X" }))
        .status,
    ).toBe(403);
  });

  it("edits details, status and settings; null clears an override; code stays", async () => {
    const first = await send("patch", siteAdmin, `/api/sites/${siteA}`, {
      name: "Main",
      board: "CBSE",
      latitude: 12.5,
      longitude: 77.5,
      settings: { overspeedLimitKmh: 45, showDriverPhone: true },
    });
    expect(first.status).toBe(200);
    expect(first.body.data).toMatchObject({
      name: "Main",
      board: "CBSE",
      code: "A",
      settings: { overspeedLimitKmh: 45, showDriverPhone: true },
      effectiveSettings: { overspeedLimitKmh: 45, showDriverPhone: true },
    });
    const second = await send("patch", siteAdmin, `/api/sites/${siteA}`, {
      status: "INACTIVE",
      latitude: null,
      longitude: null,
      settings: { overspeedLimitKmh: null },
    });
    expect(second.body.data).toMatchObject({
      status: "INACTIVE",
      latitude: null,
      settings: { showDriverPhone: true },
      effectiveSettings: { overspeedLimitKmh: 60 },
    });
    expect(
      (await send("patch", siteAdmin, `/api/sites/${siteA}`, { code: "NEW" }))
        .body.data.code,
    ).toBe("A");
    expect(
      (await send("patch", siteAdmin, `/api/sites/${siteA}`, { latitude: 10 }))
        .status,
    ).toBe(400);
  });

  it("soft-deletes an empty site; refuses one in use or for a SITE-scoped admin", async () => {
    await seedVehicle(db, orgId, "KA01A1", { site_id: siteA });
    const inUse = await send("delete", admin, `/api/sites/${siteA}`);
    expect(inUse.status).toBe(409);
    expect(inUse.body.error).toMatchObject({
      messageKey: "site.inUse",
      vehicles: 1,
      staff: 0,
      users: 1,
      routes: 0,
      passengers: 0,
    });
    // Routes and riders who haven't left keep a site too.
    await seedRoute(db, orgId, siteB, "R1");
    await seedPassenger(db, orgId, siteB, "P1");
    await seedPassenger(db, orgId, siteB, "P2", { status: "LEFT" });
    const busy = await send("delete", admin, `/api/sites/${siteB}`);
    expect(busy.body.error).toMatchObject({ routes: 1, passengers: 1 });
    await db("routes").where({ site_id: siteB }).del();
    await db("passengers").where({ site_id: siteB }).update({ status: "LEFT" });
    expect(
      (await send("delete", siteAdmin, `/api/sites/${siteA}`)).status,
    ).toBe(403);

    const res = await send("delete", admin, `/api/sites/${siteB}`);
    expect(res.status).toBe(204);
    const row = await db("sites").where({ id: siteB }).first();
    expect(row.deleted_at).not.toBeNull();
    expect((await get(admin, `/api/sites/${siteB}`)).status).toBe(404);
  });
});

describe("GET /api/sites/options", () => {
  it("lists the sites where the caller holds a permission, 403 without it, 400 for an unknown code", async () => {
    const all = await get(
      manager,
      "/api/sites/options?permission=vehicle.manage",
    );
    expect(all.status).toBe(200);
    expect(all.body.data).toEqual([
      { id: siteA, name: "Site A", code: "A", status: "ACTIVE" },
      { id: siteB, name: "Site B", code: "B", status: "ACTIVE" },
    ]);
    const own = await get(
      siteAdmin,
      "/api/sites/options?permission=staff.manage",
    );
    expect(own.body.data.map((s: { id: string }) => s.id)).toEqual([siteA]);
    expect(
      (await get(manager, "/api/sites/options?permission=user.manage")).status,
    ).toBe(403);
    expect(
      (await get(manager, "/api/sites/options?permission=platform.org.manage"))
        .status,
    ).toBe(400);
  });
});

describe("GET /api/sites/geocode", () => {
  it("searches through the geocoder port; short queries return nothing", async () => {
    const res = await get(admin, "/api/sites/geocode?q=mg%20road");
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([
      { address: "1 MG Road, Bengaluru", latitude: 12.97, longitude: 77.6 },
    ]);
    expect((await get(admin, "/api/sites/geocode?q=mg")).body.data).toEqual([]);
    expect(geocoder.queries).toEqual(["mg road"]);
  });

  it("answers 503 when the geocoder is down and needs site.manage", async () => {
    geocoder.unavailable = true;
    const res = await get(admin, "/api/sites/geocode?q=anything");
    expect(res.status).toBe(503);
    expect(res.body.error.messageKey).toBe("site.geocoderUnavailable");
    expect((await get(manager, "/api/sites/geocode?q=anything")).status).toBe(
      403,
    );
  });

  it("throttles each user", async () => {
    let last = 0;
    for (let i = 0; i < 31; i++) {
      last = (await get(admin, `/api/sites/geocode?q=query ${i}`)).status;
    }
    expect(last).toBe(429);
    expect((await get(siteAdmin, "/api/sites/geocode?q=query x")).status).toBe(
      200,
    );
  });
});
