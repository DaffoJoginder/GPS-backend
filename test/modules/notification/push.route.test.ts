import { randomUUID } from "node:crypto";
import type { Knex } from "knex";
import pino from "pino";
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
import { setConfig } from "../../../src/config.js";
import type {
  PushMessage,
  PushSendResult,
} from "../../../src/core/push/index.js";
import {
  createDeliveryWorker,
  pushUrl,
} from "../../../src/modules/notification/index.js";
import {
  cleanDb,
  closeTestDb,
  openTestDb,
  testConfig,
} from "../../helpers/db.js";
import {
  bearer,
  login,
  otpLogin,
  seedOrg,
  seedUser,
} from "../../helpers/fixtures.js";

const VAPID = {
  publicKey: "BPublicKey_-0123456789",
  privateKey: "privateKey_-0123456789",
  subject: "mailto:ops@example.test",
};
const ENDPOINT = "https://push.example.test/send/abc123";
const KEYS = { p256dh: "BKeyP256dh", auth: "authSecret" };

let db: Knex;
let orgId: string;
const users: Record<string, string> = {};
const tokens: Record<string, string> = {};
const app = () => createApp({ db });
const call = (method: "get" | "post", who: string, path: string) =>
  request(app())[method](path).set(bearer(tokens[who]));

beforeAll(async () => {
  db = await openTestDb();
});
beforeEach(async () => {
  orgId = await seedOrg(db, "alpha");
  users.admin = await seedUser(db, orgId, {
    email: "admin@alpha.test",
    roles: [{ role: "org_admin" }],
  });
  tokens.admin = (await login(app(), "alpha", "admin@alpha.test")).accessToken;
  users.parent = await seedUser(db, orgId, {
    phone: "+919800000050",
    persona: "rider",
    roles: [{ role: "parent" }],
  });
  tokens.parent = (await otpLogin(app(), "alpha", "+919800000050")).accessToken;
});
afterEach(async () => {
  setConfig(testConfig());
  await cleanDb(db);
});
afterAll(async () => {
  await closeTestDb(db);
});

describe("POST /api/notifications/push-tokens", () => {
  const register = (who: string, body: object) =>
    call("post", who, "/api/notifications/push-tokens").send(body);

  it("stores a web subscription with its keys; keys are required for web", async () => {
    expect(
      (await register("admin", { platform: "web", token: ENDPOINT })).status,
    ).toBe(400);
    expect(
      (
        await register("admin", {
          platform: "web",
          token: "http://insecure.test/x",
          keys: KEYS,
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await register("admin", {
          platform: "web",
          token: ENDPOINT,
          keys: { p256dh: "", auth: "x" },
        })
      ).status,
    ).toBe(400);
    const ok = await register("admin", {
      platform: "web",
      token: ENDPOINT,
      keys: KEYS,
    });
    expect(ok.status).toBe(204);
    expect(await db("user_push_tokens")).toMatchObject([
      { user_id: users.admin, platform: "web", token: ENDPOINT, ...KEYS },
    ]);
    // Re-registering from another account moves it there.
    await register("parent", { platform: "web", token: ENDPOINT, keys: KEYS });
    expect(await db("user_push_tokens")).toMatchObject([
      { user_id: users.parent },
    ]);
  });

  it("stores an FCM token without keys, accepts the platform in any case, and refuses keys or unknown platforms", async () => {
    expect(
      (
        await register("admin", {
          platform: "ANDROID",
          token: "fcm-token-0123456789",
        })
      ).status,
    ).toBe(204);
    expect(
      (await register("admin", { platform: "ios", token: "apns-via-fcm-01" }))
        .status,
    ).toBe(204);
    expect(
      (
        await register("admin", {
          platform: "android",
          token: "fcm-token-0123456789",
          keys: KEYS,
        })
      ).status,
    ).toBe(400);
    expect(
      (await register("admin", { platform: "windows", token: "x".repeat(20) }))
        .status,
    ).toBe(400);
    const rows = await db("user_push_tokens").orderBy("platform");
    expect(rows.map((r) => [r.platform, r.p256dh])).toEqual([
      ["android", null],
      ["ios", null],
    ]);
  });
});

describe("GET /api/notifications/push-config", () => {
  it("is disabled without VAPID keys", async () => {
    const res = await call("get", "parent", "/api/notifications/push-config");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      success: true,
      data: { webPush: { enabled: false, vapidPublicKey: null } },
    });
  });

  it("serves the public key (never the private one) to any signed-in user", async () => {
    setConfig({
      ...testConfig(),
      pushProvider: "auto",
      push: { vapid: VAPID, fcm: null },
    });
    const res = await call("get", "parent", "/api/notifications/push-config");
    expect(res.body.data).toEqual({
      webPush: { enabled: true, vapidPublicKey: VAPID.publicKey },
    });
    expect(JSON.stringify(res.body)).not.toContain(VAPID.privateKey);
    expect(
      (await request(app()).get("/api/notifications/push-config")).status,
    ).toBe(401);
  });

  it("is disabled when PUSH_PROVIDER=log", async () => {
    setConfig({
      ...testConfig(),
      pushProvider: "log",
      push: { vapid: VAPID, fcm: null },
    });
    const res = await call("get", "admin", "/api/notifications/push-config");
    expect(res.body.data.webPush).toEqual({
      enabled: false,
      vapidPublicKey: null,
    });
  });
});

describe("push delivery", () => {
  let alertId: string;

  async function seedPush(userId: string, withAlert = true) {
    const dedupe = randomUUID();
    const [row] = await db("notification_deliveries")
      .insert({
        organization_id: orgId,
        user_id: userId,
        alert_id: withAlert ? alertId : null,
        channel: "PUSH",
        event_code: "ALERT_CRITICAL",
        params: JSON.stringify({
          alertType: "SOS",
          triggeredAt: new Date().toISOString(),
        }),
        dedupe_key: dedupe,
        max_attempts: 2,
      })
      .returning("id");
    const [note] = await db("notifications")
      .insert({
        organization_id: orgId,
        user_id: userId,
        event_code: "ALERT_CRITICAL",
        severity: "CRITICAL",
        params: JSON.stringify({}),
        alert_id: withAlert ? alertId : null,
        dedupe_key: dedupe,
      })
      .returning("id");
    return { id: row.id as string, notificationId: note.id as string };
  }

  async function seedTokens(userId: string, list: [string, string][]) {
    await db("user_push_tokens").insert(
      list.map(([token, platform]) => ({
        organization_id: orgId,
        user_id: userId,
        token,
        platform,
        ...(platform === "web" ? KEYS : {}),
      })),
    );
  }

  function worker(reply: (m: PushMessage) => PushSendResult) {
    const sent: PushMessage[] = [];
    const w = createDeliveryWorker({
      db,
      sms: { send: async () => ({ messageId: null }) },
      mail: { send: async () => {} },
      push: {
        async send(m) {
          sent.push(m);
          return reply(m);
        },
      },
      logger: pino({ level: "silent" }),
      intervalMs: 1000,
      batchSize: 10,
    });
    return { w, sent };
  }

  const status = async (id: string) =>
    db("notification_deliveries").where({ id }).first();

  beforeEach(async () => {
    const [vehicle] = await db("vehicles")
      .insert({
        organization_id: orgId,
        registration_number: "KA01",
        type: "BUS",
        seating_capacity: 40,
      })
      .returning("id");
    const [alert] = await db("alerts")
      .insert({
        organization_id: orgId,
        vehicle_id: vehicle.id,
        type: "SOS",
        severity: "CRITICAL",
        source: "FIELD",
        dedupe_key: "sos:push",
        triggered_at: new Date(),
        last_occurred_at: new Date(),
      })
      .returning("id");
    alertId = alert.id;
  });

  it("sends targets with platform and keys, the link and ids, and is SENT once accepted", async () => {
    await seedTokens(users.admin, [
      [ENDPOINT, "web"],
      ["fcm-token-0123456789", "android"],
    ]);
    const { id, notificationId } = await seedPush(users.admin);
    const { w, sent } = worker((m) => ({
      accepted: m.targets.length,
      invalidTokens: [],
    }));
    await w.runOnce();
    expect(await status(id)).toMatchObject({ status: "SENT" });
    const targets = [...sent[0].targets].sort((a, b) =>
      a.platform.localeCompare(b.platform),
    );
    expect(targets).toEqual([
      { token: "fcm-token-0123456789", platform: "android", keys: null },
      { token: ENDPOINT, platform: "web", keys: KEYS },
    ]);
    expect(sent[0].title.length).toBeGreaterThan(0);
    expect(sent[0].data).toEqual({
      url: `/alerts?id=${alertId}`,
      notificationId,
      alertId,
    });
  });

  it("links parents to /parent and staff without an alert to /notifications", async () => {
    await seedTokens(users.parent, [["fcm-parent-0123456789", "ios"]]);
    await seedPush(users.parent);
    const { w, sent } = worker(() => ({ accepted: 1, invalidTokens: [] }));
    await w.runOnce();
    expect(sent[0].data?.url).toBe("/parent");
    expect(pushUrl("org_admin", null)).toBe("/notifications");
    expect(pushUrl("rider", null)).toBe("/parent");
  });

  it("retries, then FAILS, when no provider accepted it (never SENT just because a token exists)", async () => {
    await seedTokens(users.admin, [[ENDPOINT, "web"]]);
    const { id } = await seedPush(users.admin);
    const { w } = worker(() => ({ accepted: 0, invalidTokens: [] }));
    await w.runOnce();
    expect(await status(id)).toMatchObject({
      status: "PENDING",
      attempts: 1,
      last_error: "provider.PushNotAccepted",
    });
    await db("notification_deliveries")
      .where({ id })
      .update({ next_attempt_at: new Date() });
    await w.runOnce();
    expect(await status(id)).toMatchObject({ status: "FAILED", attempts: 2 });
    expect(w.stats).toMatchObject({ sent: 0, retried: 1, failed: 1 });
  });

  it("deletes invalid tokens and SKIPS when every token was invalid; SKIPS a user without tokens", async () => {
    await seedTokens(users.admin, [
      [ENDPOINT, "web"],
      ["fcm-gone-0123456789", "android"],
    ]);
    const { id } = await seedPush(users.admin);
    const none = await seedPush(users.parent);
    const { w, sent } = worker((m) => ({
      accepted: 0,
      invalidTokens: m.targets.map((t) => t.token),
    }));
    await w.runOnce();
    expect(await status(id)).toMatchObject({
      status: "SKIPPED",
      last_error: "recipient.noPush",
    });
    expect(await db("user_push_tokens")).toHaveLength(0);
    expect((await status(none.id)).status).toBe("SKIPPED");
    expect(sent).toHaveLength(1);
  });

  it("is SENT when one device accepted and another was invalid (the invalid one is forgotten)", async () => {
    await seedTokens(users.admin, [
      [ENDPOINT, "web"],
      ["fcm-gone-0123456789", "android"],
    ]);
    const { id } = await seedPush(users.admin);
    const { w } = worker(() => ({
      accepted: 1,
      invalidTokens: ["fcm-gone-0123456789"],
    }));
    await w.runOnce();
    expect((await status(id)).status).toBe("SENT");
    expect(await db("user_push_tokens").pluck("token")).toEqual([ENDPOINT]);
  });
});
