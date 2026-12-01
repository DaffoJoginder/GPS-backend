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
  seedStop,
  seedUser,
  otpLogin,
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
  method: "post" | "patch" | "delete" | "put",
  token: string,
  path: string,
  body?: object,
) => request(app())[method](path).set(bearer(token)).send(body);

const rider = (fields: object = {}) => ({
  siteId: siteA,
  externalId: "ADM-001",
  firstName: "Asha",
  lastName: "Rao",
  profile: { grade: "5", section: "B" },
  ...fields,
});

describe("POST /api/passengers", () => {
  it("creates a passenger; the external id is unique per site, any case", async () => {
    const res = await send("post", admin, "/api/passengers", rider());
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      externalId: "ADM-001",
      name: "Asha Rao",
      profile: { grade: "5", section: "B" },
      status: "ACTIVE",
      site: { id: siteA, name: "Site A" },
      guardians: [],
      primaryGuardian: null,
      transport: null,
    });
    const dup = await send(
      "post",
      admin,
      "/api/passengers",
      rider({ externalId: "adm-001" }),
    );
    expect(dup.status).toBe(409);
    expect(dup.body.error.messageKey).toBe("passenger.externalIdTaken");
    expect(
      (await send("post", admin, "/api/passengers", rider({ siteId: siteB })))
        .status,
    ).toBe(201);
  });

  it("validates the body", async () => {
    for (const bad of [
      rider({ externalId: "" }),
      rider({ externalId: "has space" }),
      rider({ firstName: "" }),
      rider({ profile: { favourite: "blue" } }),
      rider({ photoUrl: "javascript:alert(1)" }),
      rider({ status: "GONE" }),
    ]) {
      const res = await send("post", admin, "/api/passengers", bad);
      expect(res.status).toBe(400);
      expect(res.body.error.messageKey).toBe("passenger.invalidRequest");
    }
  });

  it("keeps a SITE-scoped admin to their sites", async () => {
    const res = await send(
      "post",
      siteAdmin,
      "/api/passengers",
      rider({ siteId: siteB }),
    );
    expect(res.status).toBe(403);
    expect(res.body.error.messageKey).toBe("access.scopeOutOfBounds");
  });

  it("enforces the plan's passenger limit (LEFT riders don't count), also under concurrency", async () => {
    await subscribe(db, orgId, await seedPlan(db, { max_passengers: 2 }));
    await seedPassenger(db, orgId, siteA, "OLD", { status: "LEFT" });
    await seedPassenger(db, orgId, siteA, "P1");
    const results = await Promise.all(
      ["X1", "X2", "X3"].map((externalId) =>
        send("post", admin, "/api/passengers", rider({ externalId })),
      ),
    );
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    const refused = results.find((r) => r.status === 409)!;
    expect(refused.body.error).toMatchObject({
      messageKey: "passenger.planLimit",
      limit: 2,
    });
    // Bringing a LEFT rider back counts too.
    const left = await db("passengers").where({ external_id: "OLD" }).first();
    const back = await send("patch", admin, `/api/passengers/${left.id}`, {
      status: "ACTIVE",
    });
    expect(back.status).toBe(409);
  });
});

describe("GET /api/passengers", () => {
  it("lists with filters (status, grade, route, search) inside the caller's sites", async () => {
    const p1 = await seedPassenger(db, orgId, siteA, "A1", {
      first_name: "Asha",
      profile: { grade: "5" },
    });
    await seedPassenger(db, orgId, siteA, "A2", {
      first_name: "Bala",
      profile: { grade: "6" },
      status: "LEFT",
    });
    await seedPassenger(db, orgId, siteB, "B1", { first_name: "Chitra" });
    const other = await seedOrg(db, "beta");
    await seedPassenger(db, other, await seedSite(db, other, "Z"), "Z1");
    const s1 = await seedStop(db, orgId, siteA, "Gate");
    const s2 = await seedStop(db, orgId, siteA, "School");
    const route = await seedRoute(db, orgId, siteA, "R1", [
      [s1, "07:00"],
      [s2, "07:30"],
    ]);
    await db("passenger_transport").insert({
      organization_id: orgId,
      passenger_id: p1,
      pickup_route_id: route,
      pickup_stop_id: s1,
      valid_from: "2026-01-01",
    });

    const all = await get(admin, "/api/passengers");
    expect(all.body.meta.total).toBe(3);
    expect(all.body.data[0]).toMatchObject({
      name: "Asha",
      transport: {
        pickup: { routeId: route, routeCode: "R1", stopName: "Gate" },
        drop: null,
      },
    });
    const names = async (path: string, token = admin) =>
      (await get(token, path)).body.data.map((p: { name: string }) => p.name);
    expect(await names("/api/passengers?status=ACTIVE")).toEqual([
      "Asha",
      "Chitra",
    ]);
    expect(await names("/api/passengers?grade=6")).toEqual(["Bala"]);
    expect(await names(`/api/passengers?routeId=${route}`)).toEqual(["Asha"]);
    expect(await names("/api/passengers?search=chit")).toEqual(["Chitra"]);
    expect(await names("/api/passengers", siteAdmin)).toEqual(["Asha", "Bala"]);
  });

  it("hides other organisations' passengers and refuses out-of-scope ones", async () => {
    const other = await seedOrg(db, "beta");
    const foreign = await seedPassenger(
      db,
      other,
      await seedSite(db, other, "Z"),
      "Z1",
    );
    expect((await get(admin, `/api/passengers/${foreign}`)).status).toBe(404);
    expect(
      (
        await send("patch", admin, `/api/passengers/${foreign}`, {
          firstName: "x",
        })
      ).status,
    ).toBe(404);
    const atB = await seedPassenger(db, orgId, siteB, "B1");
    expect((await get(siteAdmin, `/api/passengers/${atB}`)).status).toBe(403);
  });
});

describe("PATCH/DELETE /api/passengers/:id", () => {
  it("edits fields and the profile key by key; external id and site are fixed", async () => {
    const id = await seedPassenger(db, orgId, siteA, "A1", {
      profile: { grade: "5", section: "B" },
    });
    const res = await send("patch", admin, `/api/passengers/${id}`, {
      firstName: "Asha",
      lastName: "",
      profile: { section: null, grade: "6" },
    });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      firstName: "Asha",
      lastName: null,
      profile: { grade: "6", section: null },
    });
    for (const bad of [{ externalId: "X" }, { siteId: siteB }]) {
      expect(
        (await send("patch", admin, `/api/passengers/${id}`, bad)).status,
      ).toBe(400);
    }
  });

  it("delete marks the passenger LEFT and ends their transport", async () => {
    const id = await seedPassenger(db, orgId, siteA, "A1");
    const s1 = await seedStop(db, orgId, siteA, "Gate");
    const s2 = await seedStop(db, orgId, siteA, "School");
    const route = await seedRoute(db, orgId, siteA, "R1", [
      [s1, "07:00"],
      [s2, "07:30"],
    ]);
    await db("passenger_transport").insert({
      organization_id: orgId,
      passenger_id: id,
      pickup_route_id: route,
      pickup_stop_id: s1,
      valid_from: "2026-01-01",
    });
    expect((await send("delete", admin, `/api/passengers/${id}`)).status).toBe(
      204,
    );
    const detail = await get(admin, `/api/passengers/${id}`);
    expect(detail.body.data).toMatchObject({ status: "LEFT", transport: null });
    const [row] = await db("passenger_transport").where({ passenger_id: id });
    expect(row.valid_to).not.toBeNull();
  });
});

describe("guardians", () => {
  const mother = {
    name: "Meera Rao",
    phone: "+91 98100 00001",
    relation: "MOTHER",
  };

  it("creates a parent account (rider persona, Parent role, own-only permissions) and shares it between siblings", async () => {
    const asha = await seedPassenger(db, orgId, siteA, "A1");
    const bala = await seedPassenger(db, orgId, siteA, "A2");
    const res = await send(
      "post",
      admin,
      `/api/passengers/${asha}/guardians`,
      mother,
    );
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      name: "Meera Rao",
      phone: "+919810000001",
      relation: "MOTHER",
      isPrimary: true,
      receivesAlerts: true,
    });
    const userId = res.body.data.userId as string;
    const user = await db("users").where({ id: userId }).first();
    expect(user).toMatchObject({
      persona: "rider",
      status: "ACTIVE",
      password_hash: null,
    });
    const sibling = await send(
      "post",
      admin,
      `/api/passengers/${bala}/guardians`,
      {
        ...mother,
        name: "Ignored on reuse",
      },
    );
    expect(sibling.body.data.userId).toBe(userId);
    expect(
      await db("users").where({
        organization_id: orgId,
        phone: "+919810000001",
      }),
    ).toHaveLength(1);

    // The review bug: guardian-created parents lacked trip.view.own.
    const parent = (await otpLogin(app(), "alpha", "+919810000001"))
      .accessToken;
    const me = await get(parent, "/api/auth/me");
    expect(me.body.data.permissions).toEqual([
      "tracking.live.own",
      "trip.view.own",
    ]);
  });

  it("keeps one primary guardian and an alert recipient while transport is assigned", async () => {
    const asha = await seedPassenger(db, orgId, siteA, "A1");
    const first = (
      await send("post", admin, `/api/passengers/${asha}/guardians`, mother)
    ).body.data.userId as string;
    const second = (
      await send("post", admin, `/api/passengers/${asha}/guardians`, {
        name: "Ravi Rao",
        phone: "+919810000002",
        relation: "FATHER",
        isPrimary: true,
        receivesAlerts: false,
      })
    ).body.data.userId as string;
    const list = await get(admin, `/api/passengers/${asha}/guardians`);
    expect(
      list.body.data.map((g: { userId: string; isPrimary: boolean }) => [
        g.userId,
        g.isPrimary,
      ]),
    ).toEqual([
      [second, true],
      [first, false],
    ]);

    const s1 = await seedStop(db, orgId, siteA, "Gate");
    const s2 = await seedStop(db, orgId, siteA, "School");
    const route = await seedRoute(db, orgId, siteA, "R1", [
      [s1, "07:00"],
      [s2, "07:30"],
    ]);
    expect(
      (
        await send("put", admin, `/api/passengers/${asha}/transport`, {
          pickupRouteId: route,
          pickupStopId: s1,
          validFrom: "2026-11-01",
        })
      ).status,
    ).toBe(200);
    const mute = await send(
      "patch",
      admin,
      `/api/passengers/${asha}/guardians/${first}`,
      { receivesAlerts: false },
    );
    expect(mute.status).toBe(409);
    expect(mute.body.error.messageKey).toBe("passenger.guardianAlertsRequired");
    const drop = await send(
      "delete",
      admin,
      `/api/passengers/${asha}/guardians/${first}`,
    );
    expect(drop.status).toBe(409);

    // Removing the primary promotes the other guardian.
    expect(
      (
        await send(
          "delete",
          admin,
          `/api/passengers/${asha}/guardians/${second}`,
        )
      ).status,
    ).toBe(204);
    const after = await get(admin, `/api/passengers/${asha}`);
    expect(after.body.data.primaryGuardian.userId).toBe(first);
    expect(
      (
        await send(
          "delete",
          admin,
          `/api/passengers/${asha}/guardians/${second}`,
        )
      ).status,
    ).toBe(404);
  });

  it("refuses a guardian email another account uses", async () => {
    const asha = await seedPassenger(db, orgId, siteA, "A1");
    const res = await send("post", admin, `/api/passengers/${asha}/guardians`, {
      ...mother,
      email: "admin@alpha.test",
    });
    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({
      messageKey: "access.identityTaken",
      field: "email",
    });
  });
});

describe("parents", () => {
  let parent: string;
  let child: string;
  let otherChild: string;
  beforeEach(async () => {
    const parentId = await seedUser(db, orgId, {
      email: null,
      phone: "+919810000009",
      password: null,
      persona: "rider",
      roles: [{ role: "parent" }],
    });
    child = await seedPassenger(db, orgId, siteA, "C1", { first_name: "Kid" });
    otherChild = await seedPassenger(db, orgId, siteA, "C2");
    await seedPassenger(db, orgId, siteA, "C3", { status: "LEFT" });
    await db("passenger_guardians").insert({
      organization_id: orgId,
      passenger_id: child,
      user_id: parentId,
      relation: "MOTHER",
    });
    parent = (await otpLogin(app(), "alpha", "+919810000009")).accessToken;
  });

  it("can't list or read passengers, or their guardians (review C4)", async () => {
    for (const path of [
      "/api/passengers",
      `/api/passengers/${otherChild}`,
      `/api/passengers/${child}`,
      `/api/passengers/${otherChild}/guardians`,
      `/api/passengers/${otherChild}/transport`,
    ]) {
      const res = await get(parent, path);
      expect(res.status).toBe(403);
      expect(res.body.error.messageKey).toBe("auth.forbidden");
    }
  });

  it("reads only their own children", async () => {
    const res = await get(parent, "/api/guardian/passengers");
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([
      {
        id: child,
        name: "Kid",
        site: { id: siteA, name: "Site A" },
        profile: { grade: null, section: null },
        status: "ACTIVE",
        relation: "MOTHER",
      },
    ]);
    expect((await get(admin, "/api/guardian/passengers")).body.data).toEqual(
      [],
    );
  });
});
