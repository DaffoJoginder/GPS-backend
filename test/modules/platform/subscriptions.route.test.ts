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
  seedPassenger,
  seedPlan,
  seedPlatformUser,
  seedSite,
  seedUser,
  seedVehicle,
  subscribe,
} from "../../helpers/fixtures.js";

let db: Knex;
let finance: string;
let orgId: string;
let trialPlan: string;
const app = () => createApp({ db });

beforeAll(async () => {
  db = await openTestDb();
});
beforeEach(async () => {
  await seedPlatformUser(db, "fin@bustrack.test", {
    role: "FINANCE",
    permissions: ["platform.billing.manage", "platform.plan.manage"],
  });
  finance = (await platformLogin(app(), "fin@bustrack.test")).accessToken;
  orgId = await seedOrg(db, "alpha", { status: "TRIAL" });
  trialPlan = await seedPlan(db, { name: "Trial plan" });
  await subscribe(db, orgId, trialPlan, "TRIAL");
});
afterEach(() => cleanDb(db));
afterAll(() => closeTestDb(db));

const change = (body: object, id = orgId) =>
  request(app())
    .post(`/api/platform/organizations/${id}/subscriptions`)
    .set(bearer(finance))
    .send(body);

describe("organisation subscriptions", () => {
  it("replaces the current subscription, activates a trial org and keeps history", async () => {
    const growth = await seedPlan(db, { name: "Growth" });

    const res = await change({
      planId: growth,
      cycle: "ANNUAL",
      startDate: "2026-12-01",
      endDate: "2027-11-30",
    });

    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      planName: "Growth",
      kind: "MANUAL",
      cycle: "ANNUAL",
      startDate: "2026-12-01",
      endDate: "2027-11-30",
      current: true,
    });
    const history = await request(app())
      .get(`/api/platform/organizations/${orgId}/subscriptions`)
      .set(bearer(finance));
    expect(
      history.body.data.map((s: { planName: string; current: boolean }) => [
        s.planName,
        s.current,
      ]),
    ).toEqual([
      ["Growth", true],
      ["Trial plan", false],
    ]);
    expect(
      (await db("organizations").where({ id: orgId }).first()).status,
    ).toBe("ACTIVE");
  });

  it("refuses a plan the organisation already outgrows, an inactive plan and bad dates", async () => {
    const tiny = await seedPlan(db, { max_sites: 1 });
    await seedSite(db, orgId, "A");
    await seedSite(db, orgId, "B");
    const res = await change({
      planId: tiny,
      cycle: "MONTHLY",
      startDate: "2026-12-01",
    });
    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({
      messageKey: "platform.planLimitBelowUsage",
      metric: "sites",
      current: 2,
      limit: 1,
    });
    const fewVehicles = await seedPlan(db, { max_vehicles: 1 });
    await seedVehicle(db, orgId, "KA01A1");
    await seedVehicle(db, orgId, "KA01A2");
    await seedVehicle(db, orgId, "KA01A3", { deleted_at: new Date() });
    expect(
      (
        await change({
          planId: fewVehicles,
          cycle: "MONTHLY",
          startDate: "2026-12-01",
        })
      ).body.error,
    ).toMatchObject({ metric: "vehicles", current: 2, limit: 1 });
    const fewRiders = await seedPlan(db, { max_passengers: 1 });
    const site = (await db("sites").where({ organization_id: orgId }).first())
      .id;
    await seedPassenger(db, orgId, site, "P1");
    await seedPassenger(db, orgId, site, "P2");
    await seedPassenger(db, orgId, site, "P3", { status: "LEFT" });
    expect(
      (
        await change({
          planId: fewRiders,
          cycle: "MONTHLY",
          startDate: "2026-12-01",
        })
      ).body.error,
    ).toMatchObject({ metric: "passengers", current: 2, limit: 1 });
    const off = await seedPlan(db, { is_active: false });
    expect(
      (await change({ planId: off, cycle: "MONTHLY", startDate: "2026-12-01" }))
        .body.error.messageKey,
    ).toBe("platform.planInactive");
    expect(
      (
        await change({
          planId: trialPlan,
          cycle: "MONTHLY",
          startDate: "2026-12-01",
          endDate: "2026-11-01",
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await change(
          { planId: trialPlan, cycle: "MONTHLY", startDate: "2026-12-01" },
          crypto.randomUUID(),
        )
      ).status,
    ).toBe(404);
  });

  it("needs platform.billing.manage and a platform token", async () => {
    await seedPlatformUser(db, "ps@bustrack.test", {
      role: "PS",
      permissions: ["platform.org.manage"],
    });
    const ps = (await platformLogin(app(), "ps@bustrack.test")).accessToken;
    await seedUser(db, orgId, {
      email: "o@alpha.test",
      roles: [{ role: "org_admin" }],
    });
    const tenant = (await login(app(), "alpha", "o@alpha.test")).accessToken;
    for (const token of [ps, tenant]) {
      const res = await request(app())
        .get(`/api/platform/organizations/${orgId}/subscriptions`)
        .set(bearer(token));
      expect(res.status).toBe(403);
    }
  });
});
