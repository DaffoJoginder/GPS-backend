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
  seedDevice,
  seedOrg,
  seedPlan,
  seedPlatformUser,
  seedUser,
} from "../../helpers/fixtures.js";

let db: Knex;
let ops: string;
const app = () => createApp({ db });

beforeAll(async () => {
  db = await openTestDb();
});
beforeEach(async () => {
  await seedPlatformUser(db, "ops@bustrack.test", {
    role: "OPS",
    permissions: ["platform.dashboard.view"],
  });
  ops = (await platformLogin(app(), "ops@bustrack.test")).accessToken;
});
afterEach(() => cleanDb(db));
afterAll(() => closeTestDb(db));

describe("GET /api/platform/dashboard", () => {
  it("counts organisations and devices by status and lists trials ending soon", async () => {
    const trial = await seedOrg(db, "trial", { status: "TRIAL" });
    const active = await seedOrg(db, "active");
    await seedOrg(db, "paused", { status: "SUSPENDED" });
    await seedDevice(db, "860000000000001");
    await seedDevice(db, "860000000000002", {
      status: "ALLOCATED",
      organization_id: active,
    });
    const plan = await seedPlan(db);
    const soon = new Date(Date.now() + 3 * 86_400_000)
      .toISOString()
      .slice(0, 10);
    await db("subscriptions").insert({
      organization_id: trial,
      plan_id: plan,
      kind: "TRIAL",
      start_date: "2026-11-01",
      end_date: soon,
    });

    const res = await request(app())
      .get("/api/platform/dashboard")
      .set(bearer(ops));

    expect(res.status).toBe(200);
    expect(res.body.data.organizations).toEqual({
      total: 3,
      byStatus: { TRIAL: 1, ACTIVE: 1, SUSPENDED: 1, CANCELLED: 0 },
    });
    expect(res.body.data.devices).toEqual({
      total: 2,
      byStatus: {
        IN_STOCK: 1,
        ALLOCATED: 1,
        INSTALLED: 0,
        FAULTY: 0,
        RETIRED: 0,
      },
    });
    expect(res.body.data.trialsEndingSoon).toEqual([
      {
        organizationId: trial,
        name: "Org trial",
        slug: "trial",
        endDate: soon,
      },
    ]);
    expect(res.body.data.recentOrganizations).toHaveLength(3);
  });

  it("needs platform.dashboard.view and a platform token", async () => {
    await seedPlatformUser(db, "x@bustrack.test", {
      permissions: ["platform.device.manage"],
    });
    const noView = (await platformLogin(app(), "x@bustrack.test")).accessToken;
    const orgId = await seedOrg(db, "alpha");
    await seedUser(db, orgId, {
      email: "o@alpha.test",
      roles: [{ role: "org_admin" }],
    });
    const tenant = (await login(app(), "alpha", "o@alpha.test")).accessToken;
    for (const [token, key] of [
      [noView, "auth.forbidden"],
      [tenant, "auth.wrongAudience"],
    ]) {
      const res = await request(app())
        .get("/api/platform/dashboard")
        .set(bearer(token));
      expect(res.status).toBe(403);
      expect(res.body.error.messageKey).toBe(key);
    }
  });
});
