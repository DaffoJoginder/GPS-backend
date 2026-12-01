import { randomUUID } from "node:crypto";
import type { Knex } from "knex";
import request from "supertest";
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
import { MemoryRealtimeBus } from "../../../src/core/realtime/index.js";
import { cleanDb, closeTestDb, openTestDb } from "../../helpers/db.js";
import {
  bearer,
  login,
  seedOrg,
  seedRoute,
  seedSite,
  seedStaff,
  seedStop,
  seedTrip,
  seedUser,
  seedVehicle,
} from "../../helpers/fixtures.js";

let db: Knex;
let bus: MemoryRealtimeBus;
let orgId: string;
let siteA: string;
let siteB: string;
let vehicleA: string;
let vehicleB: string;
let tripId: string;
let alertA: string;
let alertB: string;
let betaAlert: string;
const users: Record<string, string> = {};
const tokens: Record<string, string> = {};
const app = () => createApp({ db, realtimePublisher: bus });
const get = (who: string, path: string) =>
  request(app()).get(path).set(bearer(tokens[who]));
const post = (who: string, path: string, body: object = {}) =>
  request(app()).post(path).set(bearer(tokens[who])).send(body);
const patch = (who: string, path: string, body: object) =>
  request(app()).patch(path).set(bearer(tokens[who])).send(body);
const del = (who: string, path: string) =>
  request(app()).delete(path).set(bearer(tokens[who]));

async function seedAlert(
  org: string,
  vehicleId: string,
  siteId: string | null,
  fields: Record<string, unknown> = {},
): Promise<string> {
  const [row] = await db("alerts")
    .insert({
      organization_id: org,
      vehicle_id: vehicleId,
      site_id: siteId,
      type: "OVERSPEED",
      severity: "WARNING",
      source: "TELEMETRY",
      dedupe_key: randomUUID(),
      triggered_at: new Date(),
      last_occurred_at: new Date(),
      ...fields,
    })
    .returning("id");
  return row.id as string;
}

beforeAll(async () => {
  db = await openTestDb();
});
beforeEach(async () => {
  bus = new MemoryRealtimeBus();
  orgId = await seedOrg(db, "alpha", { timezone: "Asia/Kolkata" });
  siteA = await seedSite(db, orgId, "A");
  siteB = await seedSite(db, orgId, "B");
  vehicleA = await seedVehicle(db, orgId, "KA01AA0001", { site_id: siteA });
  vehicleB = await seedVehicle(db, orgId, "KA01BB0002", { site_id: siteB });
  alertA = await seedAlert(orgId, vehicleA, siteA);
  alertB = await seedAlert(orgId, vehicleB, siteB, {
    type: "POWER_CUT",
    severity: "CRITICAL",
    source: "DEVICE",
  });

  const beta = await seedOrg(db, "beta");
  const betaSite = await seedSite(db, beta, "X");
  const betaVehicle = await seedVehicle(db, beta, "KA09XX0009", {
    site_id: betaSite,
  });
  betaAlert = await seedAlert(beta, betaVehicle, betaSite);

  const seeds: [string, Parameters<typeof seedUser>[2]][] = [
    ["admin", { roles: [{ role: "org_admin" }] }],
    [
      "siteA",
      { roles: [{ role: "site_admin", scope: "SITE", siteIds: [siteA] }] },
    ],
    ["driver", { roles: [{ role: "driver" }] }],
    ["otherDriver", { roles: [{ role: "driver" }] }],
  ];
  for (const [key, fields] of seeds) {
    users[key] = await seedUser(db, orgId, {
      email: `${key.toLowerCase()}@alpha.test`,
      ...fields,
    });
    tokens[key] = (
      await login(app(), "alpha", `${key.toLowerCase()}@alpha.test`)
    ).accessToken;
  }

  const staff = await seedStaff(db, orgId, "+919811111111", {
    user_id: users.driver,
    site_id: siteA,
  });
  const s1 = await seedStop(db, orgId, siteA, "Gate");
  const s2 = await seedStop(db, orgId, siteA, "Park");
  const route = await seedRoute(db, orgId, siteA, "M1", [
    [s1, "07:00"],
    [s2, "07:30"],
  ]);
  tripId = await seedTrip(db, orgId, siteA, route, {
    status: "IN_PROGRESS",
    vehicle_id: vehicleA,
    driver_staff_id: staff,
    started_at: new Date(),
  });
});
afterEach(async () => {
  await cleanDb(db);
});
afterAll(async () => {
  await closeTestDb(db);
});

describe("GET /api/alerts", () => {
  it("lists the organisation's alerts with names, never another organisation's", async () => {
    const res = await get("admin", "/api/alerts");
    expect(res.status).toBe(200);
    const ids = res.body.data.map((a: { id: string }) => a.id);
    expect(ids.sort()).toEqual([alertA, alertB].sort());
    expect(ids).not.toContain(betaAlert);
    expect(res.body.meta).toMatchObject({ total: 2 });
    const a = res.body.data.find((x: { id: string }) => x.id === alertA);
    expect(a).toMatchObject({
      type: "OVERSPEED",
      status: "OPEN",
      registrationNumber: "KA01AA0001",
      siteName: "Site A",
    });
  });

  it("limits a site-scoped user to their sites and filters", async () => {
    const res = await get("siteA", "/api/alerts");
    expect(res.body.data.map((a: { id: string }) => a.id)).toEqual([alertA]);
    expect((await get("siteA", `/api/alerts?siteId=${siteB}`)).status).toBe(
      403,
    );
    const critical = await get("admin", "/api/alerts?severity=CRITICAL");
    expect(critical.body.data.map((a: { id: string }) => a.id)).toEqual([
      alertB,
    ]);
    const byType = await get(
      "admin",
      "/api/alerts?type=OVERSPEED,SOS&status=OPEN",
    );
    expect(byType.body.data.map((a: { id: string }) => a.id)).toEqual([alertA]);
    expect((await get("admin", "/api/alerts?status=NOPE")).status).toBe(400);
  });

  it("needs alert.view (drivers have none)", async () => {
    expect((await get("driver", "/api/alerts")).status).toBe(403);
  });

  it("gets one alert in scope; 403 out of site scope, 404 for another org's", async () => {
    expect((await get("siteA", `/api/alerts/${alertA}`)).status).toBe(200);
    expect((await get("siteA", `/api/alerts/${alertB}`)).status).toBe(403);
    expect((await get("admin", `/api/alerts/${betaAlert}`)).status).toBe(404);
  });
});

describe("acknowledge and resolve", () => {
  it("acknowledges once, then resolves, and announces each change", async () => {
    const ack = await post("siteA", `/api/alerts/${alertA}/acknowledge`, {
      note: "Calling the driver",
    });
    expect(ack.status).toBe(200);
    expect(ack.body.data).toMatchObject({
      status: "ACKNOWLEDGED",
      ackNote: "Calling the driver",
    });
    const again = await post("admin", `/api/alerts/${alertA}/acknowledge`);
    expect(again.status).toBe(409);
    expect(again.body.error.messageKey).toBe("alert.alreadyAcknowledged");

    const resolved = await post("admin", `/api/alerts/${alertA}/resolve`, {});
    expect(resolved.status).toBe(200);
    expect(resolved.body.data.status).toBe("RESOLVED");
    expect(
      (await post("admin", `/api/alerts/${alertA}/resolve`)).body.error
        .messageKey,
    ).toBe("alert.alreadyResolved");

    const resolvedEvents = await db("domain_events").where({
      aggregate_id: alertA,
    });
    expect(resolvedEvents).toHaveLength(1);
    expect(resolvedEvents[0]).toMatchObject({
      type: "alert.resolved",
      aggregate_type: "alert",
    });
    expect(resolvedEvents[0].payload).toMatchObject({
      alertId: alertA,
      auto: false,
      resolvedBy: users.admin,
    });

    const updates = bus.published.filter((e) => e.type === "alert.updated");
    expect(updates).toHaveLength(2);
    expect(updates[0].rooms.sort()).toEqual(
      [`user:${users.admin}`, `user:${users.siteA}`].sort(),
    );
  });

  it("refuses out of site scope and another organisation's alert", async () => {
    expect(
      (await post("siteA", `/api/alerts/${alertB}/acknowledge`)).status,
    ).toBe(403);
    expect(
      (await post("admin", `/api/alerts/${betaAlert}/resolve`)).status,
    ).toBe(404);
    expect((await db("alerts").where({ id: alertB }).first()).status).toBe(
      "OPEN",
    );
  });
});

describe("POST /api/alerts/sos", () => {
  it("raises an SOS for the driver's running trip once per client request id", async () => {
    const clientRequestId = randomUUID();
    const first = await post("driver", "/api/alerts/sos", {
      clientRequestId,
      lat: 28.6,
      lng: 77.2,
    });
    expect(first.status).toBe(201);
    expect(first.body.data).toMatchObject({
      type: "SOS",
      severity: "CRITICAL",
      source: "FIELD",
      vehicleId: vehicleA,
      tripId,
      lat: 28.6,
    });
    const replay = await post("driver", "/api/alerts/sos", {
      clientRequestId,
      lat: 28.6,
      lng: 77.2,
    });
    expect(replay.status).toBe(200);
    expect(replay.body.data.id).toBe(first.body.data.id);
    expect(await db("alerts").where({ type: "SOS" })).toHaveLength(1);
    // Staff at the site were told once each.
    const inbox = await db("notifications").where({
      alert_id: first.body.data.id,
    });
    expect(inbox.map((n) => n.user_id).sort()).toEqual(
      [users.admin, users.siteA].sort(),
    );
    expect(
      bus.published.filter((e) => e.type === "alert.created"),
    ).toHaveLength(1);

    const second = await post("driver", "/api/alerts/sos", {
      clientRequestId: randomUUID(),
      tripId,
    });
    expect(second.status).toBe(201);
    expect(second.body.data.lat).toBeNull();
  });

  it("refuses a trip or vehicle the user doesn't crew", async () => {
    const trip = await post("otherDriver", "/api/alerts/sos", {
      clientRequestId: randomUUID(),
      tripId,
    });
    expect(trip.status).toBe(403);
    const vehicle = await post("otherDriver", "/api/alerts/sos", {
      clientRequestId: randomUUID(),
      vehicleId: vehicleB,
    });
    expect(vehicle.status).toBe(403);
    const none = await post("otherDriver", "/api/alerts/sos", {
      clientRequestId: randomUUID(),
    });
    expect(none.status).toBe(400);
    expect(none.body.error.messageKey).toBe("alert.sosVehicleRequired");
    expect(
      (
        await post("driver", "/api/alerts/sos", {
          clientRequestId: "not-a-uuid",
        })
      ).status,
    ).toBe(400);
  });
});

describe("/api/alert-rules", () => {
  it("creates, lists, updates and deletes org and site rules", async () => {
    const org = await post("admin", "/api/alert-rules", {
      type: "OVERSPEED",
      siteId: null,
      threshold: 70,
      durationSeconds: 20,
      channels: ["PUSH"],
    });
    expect(org.status).toBe(201);
    expect(org.body.data).toMatchObject({
      type: "OVERSPEED",
      siteId: null,
      threshold: 70,
      channels: ["IN_APP", "PUSH"],
    });
    const site = await post("siteA", "/api/alert-rules", {
      type: "OVERSPEED",
      siteId: siteA,
      threshold: 50,
    });
    expect(site.status).toBe(201);
    expect(
      (
        await post("admin", "/api/alert-rules", {
          type: "OVERSPEED",
          siteId: null,
        })
      ).status,
    ).toBe(409);

    const list = await get("siteA", "/api/alert-rules");
    expect(list.status).toBe(200);
    // Org-wide rules show too (they apply to the site unless overridden).
    expect(list.body.data.rules.map((r: { id: string }) => r.id)).toEqual([
      org.body.data.id,
      site.body.data.id,
    ]);
    expect(list.body.data.defaults.OVERSPEED.durationSeconds).toBe(15);

    const updated = await patch(
      "siteA",
      `/api/alert-rules/${site.body.data.id}`,
      { enabled: false },
    );
    expect(updated.body.data).toMatchObject({ enabled: false, threshold: 50 });
    expect(
      (await del("siteA", `/api/alert-rules/${org.body.data.id}`)).status,
    ).toBe(403);
    expect(
      (await del("siteA", `/api/alert-rules/${site.body.data.id}`)).status,
    ).toBe(204);
  });

  it("keeps scope: a site admin can't write org-wide or other sites' rules", async () => {
    expect(
      (
        await post("siteA", "/api/alert-rules", {
          type: "TAMPER",
          siteId: null,
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await post("siteA", "/api/alert-rules", {
          type: "TAMPER",
          siteId: siteB,
        })
      ).status,
    ).toBe(403);
    expect((await get("driver", "/api/alert-rules")).status).toBe(403);
  });

  it("validates values against the type's limits", async () => {
    const cases: [object, string][] = [
      [{ type: "OVERSPEED", siteId: null, threshold: 500 }, "threshold"],
      [{ type: "TAMPER", siteId: null, threshold: 10 }, "threshold"],
      [{ type: "SOS", siteId: null, enabled: false }, "enabled"],
      [{ type: "SOS", siteId: null, severity: "INFO" }, "severity"],
      [
        { type: "POWER_CUT", siteId: null, notifyGuardians: true },
        "notifyGuardians",
      ],
      [
        { type: "DEVICE_OFFLINE", siteId: null, durationSeconds: 10 },
        "durationSeconds",
      ],
    ];
    for (const [body, field] of cases) {
      const res = await post("admin", "/api/alert-rules", body);
      expect(res.status).toBe(400);
      expect(res.body.error).toMatchObject({
        messageKey: "alert.ruleInvalid",
        field,
      });
    }
  });
});
