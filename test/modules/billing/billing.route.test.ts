import type { Knex } from "knex";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../../src/app.js";
import { chooseBanner } from "../../../src/modules/billing/index.js";
import { addDays, dateInZone } from "../../../src/modules/transport/index.js";
import { cleanDb, closeTestDb, openTestDb } from "../../helpers/db.js";
import {
  bearer,
  login,
  platformLogin,
  seedOrg,
  seedPlan,
  seedPlatformUser,
  seedSite,
  seedUser,
  seedVehicle,
  subscribe,
} from "../../helpers/fixtures.js";

let db: Knex;
let orgId: string;
let betaId: string;
let planId: string;
const tokens: Record<string, string> = {};
const app = () => createApp({ db });
const get = (who: string, path: string) =>
  request(app()).get(path).set(bearer(tokens[who]));
const post = (who: string, path: string, body: object = {}) =>
  request(app()).post(path).set(bearer(tokens[who])).send(body);
const today = () => dateInZone(new Date(), "Asia/Kolkata");

beforeAll(async () => {
  db = await openTestDb();
});
afterAll(async () => {
  await cleanDb(db);
  await closeTestDb(db);
});

beforeEach(async () => {
  await cleanDb(db);
  orgId = await seedOrg(db, "alpha", {
    status: "TRIAL",
    timezone: "Asia/Kolkata",
  });
  betaId = await seedOrg(db, "beta");
  planId = await seedPlan(db, {
    name: "Growth",
    max_vehicles: 1,
    max_sites: 5,
    max_users: 10,
  });
  const sub = await subscribe(db, orgId, planId, "TRIAL");
  await db("subscriptions")
    .where({ id: sub })
    .update({ end_date: addDays(today(), 3) });
  const site = await seedSite(db, orgId, "A");
  await seedVehicle(db, orgId, "KA01A0001", { site_id: site });
  await seedUser(db, orgId, {
    email: "admin@a.test",
    roles: [{ role: "org_admin" }],
  });
  await seedUser(db, orgId, {
    email: "siteadmin@a.test",
    roles: [{ role: "site_admin", scope: "SITE", siteIds: [site] }],
  });
  await seedUser(db, betaId, {
    email: "admin@b.test",
    roles: [{ role: "org_admin" }],
  });
  await seedPlatformUser(db, "finance@bustrack.test", {
    role: "FINANCE",
    permissions: [
      "platform.billing.manage",
      "platform.plan.manage",
      "platform.dashboard.view",
    ],
  });
  await seedPlatformUser(db, "ops@bustrack.test", {
    role: "OPS",
    permissions: ["platform.device.manage", "platform.dashboard.view"],
  });
  tokens.admin = (await login(app(), "alpha", "admin@a.test")).accessToken;
  tokens.siteadmin = (
    await login(app(), "alpha", "siteadmin@a.test")
  ).accessToken;
  tokens.beta = (await login(app(), "beta", "admin@b.test")).accessToken;
  tokens.finance = (
    await platformLogin(app(), "finance@bustrack.test")
  ).accessToken;
  tokens.ops = (await platformLogin(app(), "ops@bustrack.test")).accessToken;
});

describe("tenant billing", () => {
  it("shows the plan, trial days left and usage against limits", async () => {
    const res = await get("admin", "/api/billing");
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      organization: { status: "TRIAL", statusReason: null },
      subscription: { planName: "Growth", kind: "TRIAL", daysLeft: 3 },
      features: ["ALERTS", "ATTENDANCE", "LIVE_TRACKING"],
      usage: {
        sites: { used: 1, limit: 5 },
        vehicles: { used: 1, limit: 1 },
        passengers: { used: 0, limit: null },
        users: { used: 2, limit: 10 },
      },
      checkoutAvailable: false,
    });
    expect((await get("siteadmin", "/api/billing")).status).toBe(403);
    expect((await get("finance", "/api/billing")).status).toBe(403);
    const beta = await get("beta", "/api/billing");
    expect(beta.body.data.subscription).toBeNull();
  });

  it("refuses online checkout with a clear key", async () => {
    const res = await post("admin", "/api/billing/checkout");
    expect(res.status).toBe(501);
    expect(res.body.error.messageKey).toBe("billing.paymentsUnavailable");
  });

  it("gives every user the banner, most severe first", async () => {
    const trial = await get("siteadmin", "/api/billing/banner");
    expect(trial.body.data).toEqual({
      kind: "TRIAL_ENDING",
      daysLeft: 3,
      metrics: [],
    });
    await seedVehicle(db, orgId, "KA01A0002");
    const over = await get("admin", "/api/billing/banner");
    expect(over.body.data).toEqual({
      kind: "OVER_LIMIT",
      daysLeft: null,
      metrics: ["vehicles"],
    });
    await post("finance", `/api/platform/organizations/${orgId}/invoices`, {
      subtotalMinor: 100,
      dueDate: addDays(today(), -1),
    });
    expect((await get("admin", "/api/billing/banner")).body.data.kind).toBe(
      "INVOICE_OVERDUE",
    );
    await db("subscriptions")
      .where({ organization_id: orgId })
      .update({ end_date: addDays(today(), -1) });
    expect((await get("admin", "/api/billing/banner")).body.data.kind).toBe(
      "TRIAL_ENDED",
    );
    expect((await get("beta", "/api/billing/banner")).body.data.kind).toBe(
      "NONE",
    );
  });
});

describe("invoices", () => {
  it("platform finance issues, lists, marks paid and voids; tenants read their own", async () => {
    const issued = await post(
      "finance",
      `/api/platform/organizations/${orgId}/invoices`,
      {
        subtotalMinor: 100000,
        taxMinor: 18000,
        description: "Annual plan",
        periodStart: "2026-12-01",
        periodEnd: "2027-11-30",
        dueDate: addDays(today(), 10),
      },
    );
    expect(issued.status).toBe(201);
    expect(issued.body.data).toMatchObject({
      status: "ISSUED",
      overdue: false,
      currency: "INR",
      totalMinor: 118000,
      organizationName: "Org alpha",
    });
    expect(issued.body.data.number).toMatch(/^INV-\d{4}-\d{6}$/);
    const second = await post(
      "finance",
      `/api/platform/organizations/${betaId}/invoices`,
      {
        subtotalMinor: 5,
        dueDate: today(),
      },
    );
    expect(second.body.data.number).not.toBe(issued.body.data.number);

    expect(
      (
        await post("ops", `/api/platform/organizations/${orgId}/invoices`, {
          subtotalMinor: 5,
          dueDate: today(),
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await post("finance", `/api/platform/organizations/${orgId}/invoices`, {
          subtotalMinor: -1,
          dueDate: today(),
        })
      ).body.error.messageKey,
    ).toBe("billing.invalidRequest");

    const all = await get("finance", "/api/platform/invoices");
    expect(all.body.meta.total).toBe(2);
    const alphaOnly = await get(
      "finance",
      `/api/platform/invoices?organizationId=${orgId}`,
    );
    expect(alphaOnly.body.meta.total).toBe(1);

    const mine = await get("admin", "/api/billing/invoices");
    expect(mine.body.data).toHaveLength(1);
    expect(
      (await get("admin", `/api/billing/invoices/${second.body.data.id}`))
        .status,
    ).toBe(404);
    expect(
      (await get("admin", `/api/billing/invoices/${issued.body.data.id}`))
        .status,
    ).toBe(200);

    const paid = await post(
      "finance",
      `/api/platform/invoices/${issued.body.data.id}/mark-paid`,
      {
        reference: "NEFT-123",
      },
    );
    expect(paid.body.data).toMatchObject({
      status: "PAID",
      paymentReference: "NEFT-123",
    });
    const again = await post(
      "finance",
      `/api/platform/invoices/${issued.body.data.id}/void`,
    );
    expect(again.status).toBe(409);
    expect(again.body.error.messageKey).toBe("billing.invoiceNotPayable");
    const voided = await post(
      "finance",
      `/api/platform/invoices/${second.body.data.id}/void`,
    );
    expect(voided.body.data.status).toBe("VOID");
    const filtered = await get("admin", "/api/billing/invoices?status=PAID");
    expect(filtered.body.data).toHaveLength(1);

    const actions = await db("audit_logs")
      .where({ entity_type: "invoice" })
      .pluck("action");
    expect(actions.sort()).toEqual([
      "INVOICE_ISSUED",
      "INVOICE_ISSUED",
      "INVOICE_PAID",
      "INVOICE_VOIDED",
    ]);
  });
});

describe("chooseBanner", () => {
  it("orders severities", () => {
    expect(
      chooseBanner({
        kind: "MANUAL",
        daysLeft: -2,
        overdue: true,
        overLimit: ["users"],
      }).kind,
    ).toBe("SUBSCRIPTION_ENDED");
    expect(
      chooseBanner({
        kind: "TRIAL",
        daysLeft: 8,
        overdue: false,
        overLimit: [],
      }).kind,
    ).toBe("NONE");
    expect(
      chooseBanner({
        kind: null,
        daysLeft: null,
        overdue: false,
        overLimit: [],
      }).kind,
    ).toBe("NONE");
  });
});
