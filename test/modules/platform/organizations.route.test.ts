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
  vi,
} from "vitest";
import { createApp } from "../../../src/app.js";
import { LogMailProvider } from "../../../src/core/mail/index.js";
import { cleanDb, closeTestDb, openTestDb } from "../../helpers/db.js";
import {
  PASSWORD,
  bearer,
  login,
  platformLogin,
  seedOrg,
  seedPlan,
  seedPlatformUser,
  seedSite,
  seedUser,
} from "../../helpers/fixtures.js";

let db: Knex;
let admin: string;
let planId: string;
const app = () => createApp({ db });

beforeAll(async () => {
  db = await openTestDb();
});
beforeEach(async () => {
  await seedPlatformUser(db, "sa@bustrack.test");
  admin = (await platformLogin(app(), "sa@bustrack.test")).accessToken;
  planId = await seedPlan(db, { name: "Growth", max_users: 5, max_sites: 2 });
});
afterEach(async () => {
  vi.restoreAllMocks();
  await cleanDb(db);
});
afterAll(() => closeTestDb(db));

const newOrg = (overrides: object = {}) => ({
  name: "Delhi Public School",
  slug: "dps",
  contactEmail: "Office@DPS.test",
  planId,
  admin: { name: "Anita Admin", email: "anita@dps.test" },
  ...overrides,
});

const create = (body: object, token = admin) =>
  request(app())
    .post("/api/platform/organizations")
    .set(bearer(token))
    .send(body);

describe("POST /api/platform/organizations", () => {
  it("creates a trial org with a trial subscription and an invited Org Admin who can sign in", async () => {
    const send = vi.spyOn(LogMailProvider.prototype, "send");

    const res = await create(newOrg());

    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      name: "Delhi Public School",
      slug: "dps",
      status: "TRIAL",
      industry: "SCHOOL",
      contactEmail: "office@dps.test",
      planName: "Growth",
      enabledModules: expect.arrayContaining(["passengers", "fleet"]),
      subscription: { kind: "TRIAL", current: true, cycle: null },
      usage: { users: 1, sites: 0, devices: 0 },
    });
    const admin = await db("users").where({ email: "anita@dps.test" }).first();
    expect(admin).toMatchObject({ status: "INVITED", persona: "org_admin" });

    const text = send.mock.calls[0][0].text;
    const token = text.match(/token=([\w-]+)/)![1];
    const accepted = await request(app())
      .post("/api/auth/invite/accept")
      .send({ token, password: PASSWORD });
    expect(accepted.status).toBe(200);
    const me = await request(app())
      .get("/api/auth/me")
      .set(bearer(accepted.body.data.accessToken));
    expect(me.body.data.permissions).toContain("user.manage");
    expect(me.body.data.organization.slug).toBe("dps");
  });

  it("refuses a taken or reserved slug, an unknown or inactive plan, and a plan for another industry", async () => {
    await seedOrg(db, "dps");
    expect((await create(newOrg())).body.error.messageKey).toBe(
      "platform.orgSlugTaken",
    );
    expect((await create(newOrg({ slug: "admin" }))).status).toBe(400);
    expect(
      (await create(newOrg({ slug: "x-1", planId: crypto.randomUUID() }))).body
        .error.messageKey,
    ).toBe("platform.planNotFound");
    const inactive = await seedPlan(db, { is_active: false });
    expect(
      (await create(newOrg({ slug: "x-2", planId: inactive }))).body.error
        .messageKey,
    ).toBe("platform.planInactive");
    const fleet = await seedPlan(db, { industry: "FLEET" });
    expect(
      (await create(newOrg({ slug: "x-3", planId: fleet }))).body.error
        .messageKey,
    ).toBe("platform.planIndustryMismatch");
    expect(
      (await create(newOrg({ slug: "x-4", timezone: "Mars/Olympus" }))).body
        .error.messageKey,
    ).toBe("platform.invalidRequest");
  });

  it("gives a FLEET org no passengers module", async () => {
    const res = await create(newOrg({ industry: "FLEET" }));
    expect(res.status).toBe(201);
    expect(res.body.data.enabledModules).not.toContain("passengers");
  });
});

describe("GET /api/platform/organizations", () => {
  it("lists organisations with plan and usage, filtered and searched", async () => {
    const alpha = await seedOrg(db, "alpha", { name: "Alpha School" });
    await seedOrg(db, "beta", { name: "Beta Shuttle", status: "SUSPENDED" });
    await seedSite(db, alpha, "A");
    await seedUser(db, alpha, { email: "a@alpha.test" });
    await seedUser(db, alpha, {
      phone: "+919800000001",
      email: null,
      persona: "rider",
    });

    const all = await request(app())
      .get("/api/platform/organizations")
      .set(bearer(admin));
    expect(all.status).toBe(200);
    expect(all.body.meta.total).toBe(2);
    const row = all.body.data.find((o: { slug: string }) => o.slug === "alpha");
    expect(row.usage).toEqual({
      users: 1,
      sites: 1,
      vehicles: 0,
      devices: 0,
      passengers: 0,
    });

    const suspended = await request(app())
      .get("/api/platform/organizations?status=SUSPENDED")
      .set(bearer(admin));
    expect(suspended.body.data.map((o: { slug: string }) => o.slug)).toEqual([
      "beta",
    ]);
    const searched = await request(app())
      .get("/api/platform/organizations?search=alp")
      .set(bearer(admin));
    expect(searched.body.meta.total).toBe(1);
  });

  it("404s an unknown or malformed id", async () => {
    for (const id of [crypto.randomUUID(), "nope"]) {
      const res = await request(app())
        .get(`/api/platform/organizations/${id}`)
        .set(bearer(admin));
      expect(res.status).toBe(404);
      expect(res.body.error.messageKey).toBe("platform.orgNotFound");
    }
  });
});

describe("PATCH /api/platform/organizations/:id", () => {
  it("edits contact details and enabled modules", async () => {
    const id = await seedOrg(db, "alpha");
    const res = await request(app())
      .patch(`/api/platform/organizations/${id}`)
      .set(bearer(admin))
      .send({
        name: "Alpha Academy",
        contactPhone: "+91 98000 00002",
        enabledModules: ["sites", "fleet", "tracking"],
      });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      name: "Alpha Academy",
      contactPhone: "+919800000002",
      enabledModules: ["sites", "fleet", "tracking"],
    });
    const bad = await request(app())
      .patch(`/api/platform/organizations/${id}`)
      .set(bearer(admin))
      .send({ enabledModules: ["school"] });
    expect(bad.status).toBe(400);
  });
});

describe("POST /api/platform/organizations/:id/status", () => {
  const status = (id: string, body: object) =>
    request(app())
      .post(`/api/platform/organizations/${id}/status`)
      .set(bearer(admin))
      .send(body);

  it("suspending blocks tenant sign-in, refresh and existing tokens; reactivating restores them", async () => {
    const id = await seedOrg(db, "alpha");
    await seedUser(db, id, {
      email: "o@alpha.test",
      roles: [{ role: "org_admin" }],
    });
    const before = await login(app(), "alpha", "o@alpha.test");

    const res = await status(id, { action: "SUSPEND", reason: "Unpaid" });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      status: "SUSPENDED",
      statusReason: "Unpaid",
    });

    const me = await request(app())
      .get("/api/auth/me")
      .set(bearer(before.accessToken));
    expect(me.status).toBe(401); // its session was revoked
    const refresh = await request(app())
      .post("/api/auth/refresh")
      .set("Cookie", before.cookie);
    expect(refresh.status).toBe(401);
    const again = await request(app()).post("/api/auth/login").send({
      orgSlug: "alpha",
      identifier: "o@alpha.test",
      password: PASSWORD,
    });
    expect(again.status).toBe(403);
    expect(again.body.error.messageKey).toBe("auth.orgSuspended");

    expect(
      (await status(id, { action: "REACTIVATE" })).body.data,
    ).toMatchObject({ status: "ACTIVE", statusReason: null });
    await login(app(), "alpha", "o@alpha.test");
  });

  it("refuses an impossible transition and a cancel without confirm", async () => {
    const id = await seedOrg(db, "alpha");
    const res = await status(id, { action: "ACTIVATE" });
    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({
      messageKey: "platform.orgStatusTransition",
      from: "ACTIVE",
    });
    expect((await status(id, { action: "CANCEL" })).status).toBe(400);
    expect(
      (await status(id, { action: "CANCEL", confirm: true })).body.data.status,
    ).toBe("CANCELLED");
    expect((await status(id, { action: "REACTIVATE" })).status).toBe(409);
  });
});

describe("authorisation", () => {
  it("refuses tenant tokens (wrong audience) and platform staff without platform.org.manage", async () => {
    const orgId = await seedOrg(db, "alpha");
    await seedUser(db, orgId, {
      email: "o@alpha.test",
      roles: [{ role: "org_admin" }],
    });
    const tenant = (await login(app(), "alpha", "o@alpha.test")).accessToken;
    await seedPlatformUser(db, "ops@bustrack.test", {
      role: "OPS",
      permissions: ["platform.device.manage", "platform.dashboard.view"],
    });
    const ops = (await platformLogin(app(), "ops@bustrack.test")).accessToken;

    for (const [method, path] of [
      ["get", "/api/platform/organizations"],
      ["get", `/api/platform/organizations/${orgId}`],
      ["post", "/api/platform/organizations"],
      ["patch", `/api/platform/organizations/${orgId}`],
      ["post", `/api/platform/organizations/${orgId}/status`],
    ] as const) {
      const asTenant = await request(app())[method](path).set(bearer(tenant));
      expect(asTenant.status).toBe(403);
      expect(asTenant.body.error.messageKey).toBe("auth.wrongAudience");
      const asOps = await request(app())[method](path).set(bearer(ops));
      expect(asOps.status).toBe(403);
      expect(asOps.body.error.messageKey).toBe("auth.forbidden");
      expect((await request(app())[method](path)).status).toBe(401);
    }
  });
});

describe("GET /api/platform/organizations/options", () => {
  const options = (token: string | undefined, query = "") => {
    const req = request(app()).get(
      `/api/platform/organizations/options${query}`,
    );
    return token ? req.set(bearer(token)) : req;
  };

  it("lets billing, device and org staff pick an organisation, ordered by name", async () => {
    await seedOrg(db, "zeta", { name: "Zeta Academy" });
    await seedOrg(db, "alpha", { name: "alpha School", status: "TRIAL" });
    await seedOrg(db, "mid", { name: "Middle School", status: "SUSPENDED" });
    const staff: [string, string, string[]][] = [
      ["fin@bustrack.test", "FINANCE", ["platform.billing.manage"]],
      ["ops@bustrack.test", "OPS", ["platform.device.manage"]],
      ["ps@bustrack.test", "PS", ["platform.org.manage"]],
    ];
    for (const [email, role, permissions] of staff) {
      await seedPlatformUser(db, email, { role, permissions });
      const token = (await platformLogin(app(), email)).accessToken;
      const res = await options(token);
      expect(res.status).toBe(200);
      expect(res.body.meta).toBeUndefined();
      expect(res.body.data).toEqual([
        {
          id: expect.any(String),
          name: "alpha School",
          slug: "alpha",
          status: "TRIAL",
        },
        {
          id: expect.any(String),
          name: "Middle School",
          slug: "mid",
          status: "SUSPENDED",
        },
        {
          id: expect.any(String),
          name: "Zeta Academy",
          slug: "zeta",
          status: "ACTIVE",
        },
      ]);
    }
  });

  it("narrows by name or slug and respects limit", async () => {
    await seedOrg(db, "dps-north", { name: "Delhi Public School North" });
    await seedOrg(db, "kvs", { name: "Kendriya Vidyalaya" });
    await seedOrg(db, "abc", { name: "Public Academy" });
    const names = async (query: string) =>
      (await options(admin, query)).body.data.map(
        (o: { name: string }) => o.name,
      );
    expect(await names("?search=%20PUBLIC%20")).toEqual([
      "Delhi Public School North",
      "Public Academy",
    ]);
    expect(await names("?search=KVS")).toEqual(["Kendriya Vidyalaya"]);
    expect(await names("?search=100%25")).toEqual([]);
    expect(await names("?limit=2")).toEqual([
      "Delhi Public School North",
      "Kendriya Vidyalaya",
    ]);
    expect(await names("?search=public&limit=1")).toEqual([
      "Delhi Public School North",
    ]);
    for (const bad of ["?limit=0", "?limit=51", "?limit=x", "?limit=1.5"]) {
      const res = await options(admin, bad);
      expect(res.status).toBe(400);
      expect(res.body.error.messageKey).toBe("platform.invalidRequest");
    }
    const many = await options(admin);
    expect(many.body.data).toHaveLength(3);
  });

  it("caps the default at 20 rows", async () => {
    for (let i = 0; i < 25; i++) {
      await seedOrg(db, `org-${String(i).padStart(2, "0")}`);
    }
    expect((await options(admin)).body.data).toHaveLength(20);
    expect((await options(admin, "?limit=50")).body.data).toHaveLength(25);
  });

  it("refuses platform staff without any of the three permissions, tenant tokens and anonymous calls", async () => {
    await seedPlatformUser(db, "plans@bustrack.test", {
      role: "FINANCE",
      permissions: ["platform.plan.manage", "platform.dashboard.view"],
    });
    const none = (await platformLogin(app(), "plans@bustrack.test"))
      .accessToken;
    const asNone = await options(none);
    expect(asNone.status).toBe(403);
    expect(asNone.body.error.messageKey).toBe("auth.forbidden");

    const orgId = await seedOrg(db, "alpha");
    await seedUser(db, orgId, {
      email: "o@alpha.test",
      roles: [{ role: "org_admin" }],
    });
    const tenant = (await login(app(), "alpha", "o@alpha.test")).accessToken;
    const asTenant = await options(tenant);
    expect(asTenant.status).toBe(403);
    expect(asTenant.body.error.messageKey).toBe("auth.wrongAudience");
    expect((await options(undefined)).status).toBe(401);
  });
});
