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
  seedSite,
  seedStaff,
  seedUser,
  seedVehicle,
} from "../../helpers/fixtures.js";

let db: Knex;
let orgId: string;
let siteA: string;
let siteB: string;
let admin: string;
let siteAdmin: string;
let driverUserId: string;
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
  driverUserId = await seedUser(db, orgId, {
    email: "driver@alpha.test",
    persona: "driver",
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
  method: "post" | "patch" | "put",
  token: string,
  path: string,
  body?: object,
) => request(app())[method](path).set(bearer(token)).send(body);

const raj = {
  kind: "DRIVER",
  name: "Raj Kumar",
  phone: "+91 98000 00001",
  licenceNumber: "DL-123",
  licenceExpiry: "2030-01-31",
  joiningDate: "2024-06-01",
};

describe("staff profiles", () => {
  it("creates, lists, filters and edits staff", async () => {
    const created = await send("post", admin, "/api/staff", {
      ...raj,
      siteId: siteA,
      emergencyContactPhone: "+919800000099",
    });
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({
      kind: "DRIVER",
      name: "Raj Kumar",
      phone: "+919800000001",
      status: "ACTIVE",
      site: { id: siteA, name: "Site A" },
      licenceExpired: false,
      vehicles: [],
    });
    await seedStaff(db, orgId, "+919800000002", {
      kind: "ATTENDANT",
      name: "Asha",
    });
    await seedStaff(db, await seedOrg(db, "beta"), "+919800000003");

    const all = await get(admin, "/api/staff");
    expect(all.body.data.map((s: { name: string }) => s.name)).toEqual([
      "Asha",
      "Raj Kumar",
    ]);
    expect(
      (await get(admin, "/api/staff?kind=ATTENDANT")).body.meta.total,
    ).toBe(1);
    expect((await get(admin, "/api/staff?search=raj")).body.meta.total).toBe(1);

    const id = created.body.data.id;
    const edited = await send("patch", admin, `/api/staff/${id}`, {
      status: "INACTIVE",
      licenceExpiry: "2020-01-01",
      email: "raj@alpha.test",
    });
    expect(edited.status).toBe(200);
    expect(edited.body.data).toMatchObject({
      status: "INACTIVE",
      licenceExpired: true,
      email: "raj@alpha.test",
    });
  });

  it("refuses a phone already used in the organisation and validates", async () => {
    await seedStaff(db, orgId, "+919800000001");
    const res = await send("post", admin, "/api/staff", raj);
    expect(res.status).toBe(409);
    expect(res.body.error.messageKey).toBe("fleet.staffPhoneTaken");
    // Another organisation may use the same phone.
    await seedStaff(db, await seedOrg(db, "beta"), "+919800000005");
    expect(
      (
        await send("post", admin, "/api/staff", {
          ...raj,
          phone: "+919800000005",
        })
      ).status,
    ).toBe(201);
    for (const bad of [
      { ...raj, kind: "CONDUCTOR" },
      { ...raj, phone: "12" },
      { ...raj, licenceExpiry: "soon" },
    ]) {
      expect((await send("post", admin, "/api/staff", bad)).status).toBe(400);
    }
  });

  it("links a profile to an account at most once, and only to a live user of the organisation", async () => {
    const linked = await send("post", admin, "/api/staff", {
      ...raj,
      userId: driverUserId,
    });
    expect(linked.body.data.userId).toBe(driverUserId);
    const twice = await send("post", admin, "/api/staff", {
      ...raj,
      phone: "+919800000009",
      userId: driverUserId,
    });
    expect(twice.status).toBe(409);
    expect(twice.body.error.messageKey).toBe("fleet.staffUserLinked");
    const outsider = await seedUser(db, await seedOrg(db, "beta"), {
      email: "x@beta.test",
    });
    const foreign = await send("post", admin, "/api/staff", {
      ...raj,
      phone: "+919800000008",
      userId: outsider,
    });
    expect(foreign.status).toBe(404);
    expect(foreign.body.error.messageKey).toBe("fleet.staffUserNotFound");
    const unlinked = await send(
      "patch",
      admin,
      `/api/staff/${linked.body.data.id}`,
      {
        userId: null,
      },
    );
    expect(unlinked.body.data.userId).toBeNull();
  });

  it("re-checks the linked account only when it changes", async () => {
    const created = await send("post", admin, "/api/staff", {
      ...raj,
      userId: driverUserId,
    });
    expect(created.status).toBe(201);
    const path = `/api/staff/${created.body.data.id}`;
    await db("users")
      .where({ id: driverUserId })
      .update({ status: "INACTIVE" });

    // The edit form sends the same (now inactive) userId back.
    const edited = await send("patch", admin, path, {
      name: "Raj K.",
      phone: "+91 98000 00077",
      userId: driverUserId,
    });
    expect(edited.status).toBe(200);
    expect(edited.body.data).toMatchObject({
      name: "Raj K.",
      phone: "+919800000077",
      userId: driverUserId,
    });
    const deactivated = await send("patch", admin, path, {
      status: "INACTIVE",
      userId: driverUserId,
    });
    expect(deactivated.status).toBe(200);
    expect(deactivated.body.data.status).toBe("INACTIVE");

    // A different inactive user is still refused.
    const other = await seedUser(db, orgId, {
      email: "gone@alpha.test",
      status: "INACTIVE",
    });
    const relink = await send("patch", admin, path, { userId: other });
    expect(relink.status).toBe(404);
    expect(relink.body.error.messageKey).toBe("fleet.staffUserNotFound");

    const unlinked = await send("patch", admin, path, { userId: null });
    expect(unlinked.status).toBe(200);
    expect(unlinked.body.data.userId).toBeNull();
  });

  it("keeps a SITE-scoped manager to staff at their sites", async () => {
    const atB = await seedStaff(db, orgId, "+919800000002", { site_id: siteB });
    const siteless = await seedStaff(db, orgId, "+919800000003");
    await seedStaff(db, orgId, "+919800000004", {
      site_id: siteA,
      name: "Mine",
    });
    const list = await get(siteAdmin, "/api/staff");
    expect(list.body.data.map((s: { name: string }) => s.name)).toEqual([
      "Mine",
    ]);
    expect((await get(siteAdmin, `/api/staff/${atB}`)).status).toBe(403);
    expect((await get(siteAdmin, `/api/staff/${siteless}`)).status).toBe(403);
    expect(
      (await send("patch", siteAdmin, `/api/staff/${atB}`, { name: "X" }))
        .status,
    ).toBe(403);
    expect(
      (await send("post", siteAdmin, "/api/staff", raj)).body.error.messageKey,
    ).toBe("fleet.siteRequired");
    expect(
      (await send("post", siteAdmin, "/api/staff", { ...raj, siteId: siteB }))
        .status,
    ).toBe(403);
  });

  it("shows a driver (staff.view without staff.manage) only their own profile", async () => {
    const own = await seedStaff(db, orgId, "+919800000001", {
      user_id: driverUserId,
    });
    const colleague = await seedStaff(db, orgId, "+919800000002");
    const list = await get(driver, "/api/staff");
    expect(list.status).toBe(200);
    expect(list.body.data.map((s: { id: string }) => s.id)).toEqual([own]);
    expect((await get(driver, `/api/staff/${own}`)).status).toBe(200);
    expect((await get(driver, `/api/staff/${colleague}`)).status).toBe(404);
    expect((await send("post", driver, "/api/staff", raj)).status).toBe(403);
  });

  it("isolates organisations", async () => {
    const foreign = await seedStaff(
      db,
      await seedOrg(db, "beta"),
      "+919800000001",
    );
    expect((await get(admin, `/api/staff/${foreign}`)).status).toBe(404);
    expect(
      (await send("patch", admin, `/api/staff/${foreign}`, { name: "X" }))
        .status,
    ).toBe(404);
  });
});

describe("vehicle crew", () => {
  it("replaces a vehicle's crew, warns about an expired licence and shows it on both sides", async () => {
    const bus = await seedVehicle(db, orgId, "KA01A1", { site_id: siteA });
    const d = await seedStaff(db, orgId, "+919800000001", {
      site_id: siteA,
      name: "Dev",
      licence_expiry: "2020-01-01",
    });
    const a = await seedStaff(db, orgId, "+919800000002", {
      site_id: siteA,
      kind: "ATTENDANT",
      name: "Asha",
    });
    const res = await send("put", siteAdmin, `/api/vehicles/${bus}/staff`, {
      assignments: [
        { staffId: d, role: "PRIMARY", validFrom: "2026-11-01" },
        {
          staffId: a,
          role: "BACKUP",
          validFrom: "2026-11-01",
          validTo: "2026-12-31",
        },
      ],
    });
    expect(res.status).toBe(200);
    expect(res.body.data.assignments).toEqual([
      expect.objectContaining({
        staffId: d,
        role: "PRIMARY",
        licenceExpired: true,
      }),
      expect.objectContaining({
        staffId: a,
        role: "BACKUP",
        validTo: "2026-12-31",
      }),
    ]);
    expect(res.body.data.warnings).toEqual([
      { staffId: d, messageKey: "fleet.licenceExpired" },
    ]);
    expect(
      (await get(siteAdmin, `/api/vehicles/${bus}`)).body.data.driver,
    ).toEqual({
      id: d,
      name: "Dev",
    });
    expect(
      (await get(siteAdmin, `/api/staff/${a}`)).body.data.vehicles,
    ).toEqual([
      {
        vehicleId: bus,
        registrationNumber: "KA01A1",
        role: "BACKUP",
        validFrom: "2026-11-01",
        validTo: "2026-12-31",
      },
    ]);
    expect(
      (await get(siteAdmin, `/api/vehicles/${bus}/staff`)).body.data,
    ).toHaveLength(2);

    const cleared = await send("put", siteAdmin, `/api/vehicles/${bus}/staff`, {
      assignments: [],
    });
    expect(cleared.body.data.assignments).toEqual([]);
  });

  it("refuses duplicates, bad periods, inactive, unknown or out-of-scope staff", async () => {
    const bus = await seedVehicle(db, orgId, "KA01A1", { site_id: siteA });
    const busB = await seedVehicle(db, orgId, "KA01B1", { site_id: siteB });
    const mine = await seedStaff(db, orgId, "+919800000001", {
      site_id: siteA,
    });
    const theirs = await seedStaff(db, orgId, "+919800000002", {
      site_id: siteB,
    });
    const off = await seedStaff(db, orgId, "+919800000003", {
      site_id: siteA,
      status: "INACTIVE",
    });
    const foreign = await seedStaff(
      db,
      await seedOrg(db, "beta"),
      "+919800000004",
    );
    const put = (vehicle: string, staffId: string, extra: object = {}) =>
      send("put", siteAdmin, `/api/vehicles/${vehicle}/staff`, {
        assignments: [
          { staffId, role: "PRIMARY", validFrom: "2026-11-01", ...extra },
        ],
      });

    const dup = await send("put", siteAdmin, `/api/vehicles/${bus}/staff`, {
      assignments: [
        { staffId: mine, role: "PRIMARY", validFrom: "2026-11-01" },
        { staffId: mine, role: "BACKUP", validFrom: "2026-11-01" },
      ],
    });
    expect(dup.body.error.messageKey).toBe("fleet.assignmentDuplicate");
    expect((await put(bus, mine, { validTo: "2026-10-01" })).status).toBe(400);
    expect((await put(bus, off)).body.error.messageKey).toBe(
      "fleet.staffInactive",
    );
    expect((await put(bus, foreign)).status).toBe(404);
    expect((await put(bus, theirs)).status).toBe(403);
    expect((await put(busB, mine)).status).toBe(403);
    expect(await db("vehicle_staff")).toEqual([]);
  });

  it("needs staff.manage to change a crew and vehicle.view to read it", async () => {
    const bus = await seedVehicle(db, orgId, "KA01A1");
    expect(
      (
        await send("put", driver, `/api/vehicles/${bus}/staff`, {
          assignments: [],
        })
      ).status,
    ).toBe(403);
    expect((await get(driver, `/api/vehicles/${bus}/staff`)).status).toBe(403);
  });
});
