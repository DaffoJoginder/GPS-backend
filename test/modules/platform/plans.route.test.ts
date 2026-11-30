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
import {
  bearer,
  login,
  platformLogin,
  seedOrg,
  seedPlan,
  seedPlatformUser,
  seedUser,
  subscribe,
  seedVehicle,
} from "../../helpers/fixtures.js";

let db: Knex;
let finance: string;
let support: string;
let ops: string;
const app = () => createApp({ db });

beforeAll(async () => {
  db = await openTestDb();
});
beforeEach(async () => {
  await seedPlatformUser(db, "fin@bustrack.test", {
    role: "FINANCE",
    permissions: ["platform.plan.manage", "platform.billing.manage"],
  });
  await seedPlatformUser(db, "ps@bustrack.test", {
    role: "PS",
    permissions: ["platform.org.manage"],
  });
  await seedPlatformUser(db, "ops@bustrack.test", {
    role: "OPS",
    permissions: ["platform.device.manage"],
  });
  finance = (await platformLogin(app(), "fin@bustrack.test")).accessToken;
  support = (await platformLogin(app(), "ps@bustrack.test")).accessToken;
  ops = (await platformLogin(app(), "ops@bustrack.test")).accessToken;
});
afterEach(() => cleanDb(db));
afterAll(() => closeTestDb(db));

const starter = {
  name: "Starter",
  industry: "SCHOOL",
  limits: { sites: 1, vehicles: 10, passengers: 500, users: 10 },
  smsCredits: 1000,
  featureKeys: ["LIVE_TRACKING", "ALERTS", "ALERTS"],
};

describe("plans", () => {
  it("creates, reads, lists and edits a plan", async () => {
    const created = await request(app())
      .post("/api/platform/plans")
      .set(bearer(finance))
      .send(starter);
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({
      name: "Starter",
      industry: "SCHOOL",
      limits: { sites: 1, vehicles: 10, passengers: 500, users: 10 },
      featureKeys: ["ALERTS", "LIVE_TRACKING"],
      retentionDays: 90,
      isActive: true,
      organizationCount: 0,
    });
    const id = created.body.data.id;

    const patched = await request(app())
      .patch(`/api/platform/plans/${id}`)
      .set(bearer(finance))
      .send({ limits: { users: null }, isActive: false });
    expect(patched.body.data).toMatchObject({
      limits: { sites: 1, users: null },
      isActive: false,
    });

    const list = await request(app())
      .get("/api/platform/plans?active=false")
      .set(bearer(finance));
    expect(list.body.data.map((p: { id: string }) => p.id)).toEqual([id]);
    expect(
      (
        await request(app())
          .get(`/api/platform/plans/${id}`)
          .set(bearer(finance))
      ).body.data.name,
    ).toBe("Starter");
  });

  it("refuses a duplicate name (any case) and an invalid body", async () => {
    await seedPlan(db, { name: "starter" });
    const dup = await request(app())
      .post("/api/platform/plans")
      .set(bearer(finance))
      .send(starter);
    expect(dup.status).toBe(409);
    expect(dup.body.error.messageKey).toBe("platform.planNameTaken");
    const bad = await request(app())
      .post("/api/platform/plans")
      .set(bearer(finance))
      .send({ ...starter, featureKeys: ["TELEPORT"] });
    expect(bad.status).toBe(400);
  });

  it("refuses lowering a limit below what an organisation on the plan uses", async () => {
    const id = await seedPlan(db, { max_users: 10 });
    const orgId = await seedOrg(db, "alpha");
    await subscribe(db, orgId, id);
    await seedUser(db, orgId, { email: "a@alpha.test" });
    await seedUser(db, orgId, { email: "b@alpha.test" });

    const res = await request(app())
      .patch(`/api/platform/plans/${id}`)
      .set(bearer(finance))
      .send({ limits: { users: 1 } });
    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({
      messageKey: "platform.planLimitBelowUsage",
      metric: "users",
      organizations: 1,
    });
    await seedVehicle(db, orgId, "KA01A1");
    await seedVehicle(db, orgId, "KA01A2");
    const vehicles = await request(app())
      .patch(`/api/platform/plans/${id}`)
      .set(bearer(finance))
      .send({ limits: { vehicles: 1 } });
    expect(vehicles.body.error).toMatchObject({
      metric: "vehicles",
      organizations: 1,
    });
    expect(
      (
        await request(app())
          .patch(`/api/platform/plans/${id}`)
          .set(bearer(finance))
          .send({ limits: { users: 2 } })
      ).status,
    ).toBe(200);
  });

  it("lets org managers read plans (for the create form) but not write them", async () => {
    await seedPlan(db, { name: "Basic" });
    expect(
      (await request(app()).get("/api/platform/plans").set(bearer(support)))
        .status,
    ).toBe(200);
    const write = await request(app())
      .post("/api/platform/plans")
      .set(bearer(support))
      .send(starter);
    expect(write.status).toBe(403);
    expect(
      (await request(app()).get("/api/platform/plans").set(bearer(ops))).status,
    ).toBe(403);
  });

  it("refuses tenant tokens", async () => {
    const orgId = await seedOrg(db, "alpha");
    await seedUser(db, orgId, {
      email: "o@alpha.test",
      roles: [{ role: "org_admin" }],
    });
    const tenant = (await login(app(), "alpha", "o@alpha.test")).accessToken;
    const res = await request(app())
      .get("/api/platform/plans")
      .set(bearer(tenant));
    expect(res.status).toBe(403);
    expect(res.body.error.messageKey).toBe("auth.wrongAudience");
  });
});
