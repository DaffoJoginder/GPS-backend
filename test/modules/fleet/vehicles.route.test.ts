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
  seedDevice,
  seedOrg,
  seedPlan,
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
  method: "post" | "patch" | "delete",
  token: string,
  path: string,
  body?: object,
) => request(app())[method](path).set(bearer(token)).send(body);

const bus = {
  registrationNumber: "ka 01 ab 1234",
  type: "bus",
  seatingCapacity: 40,
};

describe("GET /api/vehicles", () => {
  it("lists the organisation's vehicles with site, device and driver; filters and searches", async () => {
    const other = await seedOrg(db, "beta");
    await seedVehicle(db, other, "ZZ01");
    const v1 = await seedVehicle(db, orgId, "KA01A1", { site_id: siteA });
    await seedVehicle(db, orgId, "KA01B2", {
      site_id: siteB,
      status: "MAINTENANCE",
    });
    await seedVehicle(db, orgId, "KA01C3");
    await seedVehicle(db, orgId, "KA01D4", { deleted_at: new Date() });
    const device = await seedDevice(db, "860000000000001", {
      status: "INSTALLED",
      organization_id: orgId,
    });
    await db("vehicle_devices").insert({
      organization_id: orgId,
      vehicle_id: v1,
      device_id: device,
    });
    const driver = await seedStaff(db, orgId, "+919800000001", { name: "Dev" });
    await db("vehicle_staff").insert({
      organization_id: orgId,
      vehicle_id: v1,
      staff_id: driver,
      role: "PRIMARY",
      valid_from: "2026-11-01",
    });

    const res = await get(admin, "/api/vehicles");
    expect(res.status).toBe(200);
    expect(res.body.meta.total).toBe(3);
    expect(res.body.data[0]).toMatchObject({
      registrationNumber: "KA01A1",
      site: { id: siteA, name: "Site A" },
      device: { id: device, imei: "860000000000001" },
      driver: { id: driver, name: "Dev" },
      staffCount: 1,
    });
    expect(
      (await get(admin, "/api/vehicles?status=MAINTENANCE")).body.meta.total,
    ).toBe(1);
    expect(
      (await get(admin, `/api/vehicles?siteId=${siteB}`)).body.data[0]
        .registrationNumber,
    ).toBe("KA01B2");
    expect(
      (await get(admin, "/api/vehicles?search=ka01%20c")).body.meta.total,
    ).toBe(1);
  });

  it("shows a SITE-scoped admin only vehicles at their sites (not site-less ones)", async () => {
    await seedVehicle(db, orgId, "KA01A1", { site_id: siteA });
    await seedVehicle(db, orgId, "KA01B2", { site_id: siteB });
    await seedVehicle(db, orgId, "KA01C3");
    const res = await get(siteAdmin, "/api/vehicles");
    expect(
      res.body.data.map(
        (v: { registrationNumber: string }) => v.registrationNumber,
      ),
    ).toEqual(["KA01A1"]);
  });
});

describe("POST /api/vehicles", () => {
  it("creates a vehicle with a normalised registration and upper-case type", async () => {
    const res = await send("post", admin, "/api/vehicles", {
      ...bus,
      siteId: siteA,
      make: "Tata",
      year: 2022,
      overspeedLimitKmh: 50,
    });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      registrationNumber: "KA01AB1234",
      type: "BUS",
      make: "Tata",
      year: 2022,
      status: "ACTIVE",
      seatingCapacity: 40,
      overspeedLimitKmh: 50,
      site: { id: siteA },
      device: null,
      driver: null,
    });
    const dup = await send("post", admin, "/api/vehicles", {
      ...bus,
      registrationNumber: "KA01AB 1234",
    });
    expect(dup.status).toBe(409);
    expect(dup.body.error.messageKey).toBe("fleet.registrationTaken");
  });

  it("frees a deleted vehicle's registration", async () => {
    await seedVehicle(db, orgId, "KA01AB1234", { deleted_at: new Date() });
    expect((await send("post", admin, "/api/vehicles", bus)).status).toBe(201);
  });

  it("validates the body", async () => {
    for (const bad of [
      { ...bus, registrationNumber: "x" },
      { ...bus, seatingCapacity: 0 },
      { ...bus, siteId: "not-a-uuid" },
      { ...bus, status: "SCRAPPED" },
      { ...bus, year: 1800 },
    ]) {
      const res = await send("post", admin, "/api/vehicles", bad);
      expect(res.status).toBe(400);
      expect(res.body.error.messageKey).toBe("fleet.invalidRequest");
    }
  });

  it("keeps a SITE-scoped admin to their own sites and needs a site", async () => {
    const none = await send("post", siteAdmin, "/api/vehicles", bus);
    expect(none.status).toBe(400);
    expect(none.body.error.messageKey).toBe("fleet.siteRequired");
    const other = await send("post", siteAdmin, "/api/vehicles", {
      ...bus,
      siteId: siteB,
    });
    expect(other.status).toBe(403);
    expect(other.body.error.messageKey).toBe("access.scopeOutOfBounds");
    expect(
      (
        await send("post", siteAdmin, "/api/vehicles", {
          ...bus,
          siteId: siteA,
        })
      ).status,
    ).toBe(201);
  });

  it("refuses another organisation's or a deleted site", async () => {
    const foreign = await seedSite(db, await seedOrg(db, "beta"), "Z");
    const res = await send("post", admin, "/api/vehicles", {
      ...bus,
      siteId: foreign,
    });
    expect(res.status).toBe(404);
    expect(res.body.error.messageKey).toBe("site.notFound");
    await db("sites").where({ id: siteB }).update({ deleted_at: db.fn.now() });
    expect(
      (await send("post", admin, "/api/vehicles", { ...bus, siteId: siteB }))
        .status,
    ).toBe(404);
  });

  it("enforces the plan's vehicle limit, also against concurrent creates", async () => {
    await subscribe(db, orgId, await seedPlan(db, { max_vehicles: 2 }));
    await seedVehicle(db, orgId, "KA01X1");
    await seedVehicle(db, orgId, "KA01X9", { deleted_at: new Date() });
    const results = await Promise.all(
      ["KA01Y1", "KA01Y2", "KA01Y3"].map((reg) =>
        send("post", admin, "/api/vehicles", {
          ...bus,
          registrationNumber: reg,
        }),
      ),
    );
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    expect(results.find((r) => r.status === 409)!.body.error).toMatchObject({
      messageKey: "fleet.planVehicleLimit",
      limit: 2,
    });
    expect(
      await db("vehicles")
        .where({ organization_id: orgId })
        .whereNull("deleted_at")
        .count(),
    ).toEqual([{ count: "2" }]);
  });

  it("needs vehicle.manage", async () => {
    await seedUser(db, orgId, {
      email: "driver@alpha.test",
      roles: [{ role: "driver" }],
    });
    const driver = (await login(app(), "alpha", "driver@alpha.test"))
      .accessToken;
    expect((await send("post", driver, "/api/vehicles", bus)).status).toBe(403);
    expect((await get(driver, "/api/vehicles")).status).toBe(403);
  });
});

describe("GET/PATCH/DELETE /api/vehicles/:id", () => {
  it("returns 404 for another organisation's, a deleted or a malformed id; 403 outside site scope", async () => {
    const foreign = await seedVehicle(db, await seedOrg(db, "beta"), "ZZ01");
    expect((await get(admin, `/api/vehicles/${foreign}`)).status).toBe(404);
    expect(
      (
        await send("patch", admin, `/api/vehicles/${foreign}`, {
          status: "INACTIVE",
        })
      ).status,
    ).toBe(404);
    const gone = await seedVehicle(db, orgId, "KA01D1", {
      deleted_at: new Date(),
    });
    expect((await get(admin, `/api/vehicles/${gone}`)).status).toBe(404);
    expect((await get(admin, "/api/vehicles/123")).body.error.messageKey).toBe(
      "fleet.vehicleNotFound",
    );
    const atB = await seedVehicle(db, orgId, "KA01B1", { site_id: siteB });
    const siteless = await seedVehicle(db, orgId, "KA01C1");
    expect((await get(siteAdmin, `/api/vehicles/${atB}`)).status).toBe(403);
    expect((await get(siteAdmin, `/api/vehicles/${siteless}`)).status).toBe(
      403,
    );
  });

  it("edits a vehicle; moving it needs reach over the new site; registration is fixed", async () => {
    const id = await seedVehicle(db, orgId, "KA01A1", { site_id: siteA });
    const res = await send("patch", siteAdmin, `/api/vehicles/${id}`, {
      status: "MAINTENANCE",
      colour: "Yellow",
      make: "",
    });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      status: "MAINTENANCE",
      colour: "Yellow",
      make: null,
    });
    expect(
      (await send("patch", siteAdmin, `/api/vehicles/${id}`, { siteId: siteB }))
        .status,
    ).toBe(403);
    expect(
      (await send("patch", siteAdmin, `/api/vehicles/${id}`, { siteId: null }))
        .body.error.messageKey,
    ).toBe("fleet.siteRequired");
    expect(
      (
        await send("patch", admin, `/api/vehicles/${id}`, {
          registrationNumber: "NEW1",
        })
      ).status,
    ).toBe(400);
    const moved = await send("patch", admin, `/api/vehicles/${id}`, {
      siteId: siteB,
    });
    expect(moved.body.data.site).toEqual({ id: siteB, name: "Site B" });
  });

  it("soft-deletes a vehicle without a device, dropping its crew", async () => {
    const id = await seedVehicle(db, orgId, "KA01A1", { site_id: siteA });
    const staff = await seedStaff(db, orgId, "+919800000001");
    await db("vehicle_staff").insert({
      organization_id: orgId,
      vehicle_id: id,
      staff_id: staff,
      role: "PRIMARY",
      valid_from: "2026-11-01",
    });
    expect(
      (await send("delete", siteAdmin, `/api/vehicles/${id}`)).status,
    ).toBe(204);
    expect(
      (await db("vehicles").where({ id }).first()).deleted_at,
    ).not.toBeNull();
    expect(await db("vehicle_staff").where({ vehicle_id: id })).toEqual([]);
    expect((await get(admin, `/api/vehicles/${id}`)).status).toBe(404);
  });
});
