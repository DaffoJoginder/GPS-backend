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
import type { MailMessage } from "../../../src/core/mail/index.js";
import type { PushMessage } from "../../../src/core/push/index.js";
import { createEntitlementsProvider } from "../../../src/modules/platform/index.js";
import {
  createDeliveryWorker,
  createNotifier,
  signWebhook,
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
  seedOrg,
  seedSite,
  seedUser,
  seedVehicle,
} from "../../helpers/fixtures.js";

const SECRET = "test-webhook-secret";
let db: Knex;
let orgId: string;
let betaId: string;
let siteA: string;
let alertId: string;
const users: Record<string, string> = {};
const tokens: Record<string, string> = {};
const app = () => createApp({ db });
const call = (
  method: "get" | "post" | "put" | "delete",
  who: string,
  path: string,
) => request(app())[method](path).set(bearer(tokens[who]));

async function seedNote(
  userId: string,
  org = orgId,
  fields: Record<string, unknown> = {},
): Promise<string> {
  const [row] = await db("notifications")
    .insert({
      organization_id: org,
      user_id: userId,
      event_code: "ALERT_WARNING",
      severity: "WARNING",
      params: JSON.stringify({ alertType: "OVERSPEED" }),
      dedupe_key: randomUUID(),
      ...fields,
    })
    .returning("id");
  return row.id as string;
}

async function seedDelivery(
  userId: string,
  channel: "SMS" | "EMAIL" | "PUSH",
  fields: Record<string, unknown> = {},
): Promise<string> {
  const [row] = await db("notification_deliveries")
    .insert({
      organization_id: orgId,
      user_id: userId,
      alert_id: alertId,
      channel,
      event_code: "ALERT_CRITICAL",
      params: JSON.stringify({
        alertType: "SOS",
        severity: "CRITICAL",
        registrationNumber: "KA01AA0001",
        siteName: "Site A",
        triggeredAt: new Date().toISOString(),
      }),
      dedupe_key: randomUUID(),
      max_attempts: 2,
      ...fields,
    })
    .returning("id");
  return row.id as string;
}

beforeAll(async () => {
  db = await openTestDb();
});
beforeEach(async () => {
  orgId = await seedOrg(db, "alpha", { timezone: "Asia/Kolkata" });
  siteA = await seedSite(db, orgId, "A");
  const siteB = await seedSite(db, orgId, "B");
  betaId = await seedOrg(db, "beta");
  const vehicle = await seedVehicle(db, orgId, "KA01AA0001", {
    site_id: siteA,
  });
  const [alert] = await db("alerts")
    .insert({
      organization_id: orgId,
      vehicle_id: vehicle,
      site_id: siteA,
      type: "SOS",
      severity: "CRITICAL",
      source: "FIELD",
      dedupe_key: "sos:test",
      triggered_at: new Date(),
      last_occurred_at: new Date(),
    })
    .returning("id");
  alertId = alert.id;
  const seeds: [string, Parameters<typeof seedUser>[2]][] = [
    ["admin", { phone: "+919800000001", roles: [{ role: "org_admin" }] }],
    [
      "sitea",
      {
        phone: "+919800000002",
        roles: [{ role: "site_admin", scope: "SITE", siteIds: [siteA] }],
      },
    ],
    [
      "siteb",
      {
        phone: "+919800000003",
        roles: [{ role: "site_admin", scope: "SITE", siteIds: [siteB] }],
      },
    ],
    ["driver", { roles: [{ role: "driver" }] }],
  ];
  for (const [key, fields] of seeds) {
    users[key] = await seedUser(db, orgId, {
      email: `${key}@alpha.test`,
      ...fields,
    });
    tokens[key] = (
      await login(app(), "alpha", `${key}@alpha.test`)
    ).accessToken;
  }
  users.beta = await seedUser(db, betaId, {
    phone: "+919800000099",
    roles: [{ role: "org_admin" }],
  });
});
afterEach(async () => {
  setConfig(testConfig());
  await cleanDb(db);
});
afterAll(async () => {
  await closeTestDb(db);
});

describe("inbox", () => {
  it("lists only the caller's notifications, counts and marks them read", async () => {
    const mine = await seedNote(users.driver);
    const older = await seedNote(users.driver, orgId, {
      created_at: new Date(Date.now() - 60_000),
    });
    const theirs = await seedNote(users.admin);
    await seedNote(users.beta, betaId);

    const list = await call("get", "driver", "/api/notifications");
    expect(list.status).toBe(200);
    expect(list.body.data.map((n: { id: string }) => n.id)).toEqual([
      mine,
      older,
    ]);
    expect(list.body.data[0]).toMatchObject({
      eventCode: "ALERT_WARNING",
      params: { alertType: "OVERSPEED" },
      read: false,
    });
    expect(
      (await call("get", "driver", "/api/notifications/unread-count")).body
        .data,
    ).toEqual({ count: 2 });

    expect(
      (await call("post", "driver", `/api/notifications/${theirs}/read`))
        .status,
    ).toBe(404);
    const read = await call(
      "post",
      "driver",
      `/api/notifications/${mine}/read`,
    );
    expect(read.body.data.read).toBe(true);
    const unread = await call(
      "get",
      "driver",
      "/api/notifications?unread=true",
    );
    expect(unread.body.data.map((n: { id: string }) => n.id)).toEqual([older]);

    const all = await call("post", "driver", "/api/notifications/read-all");
    expect(all.body.data).toEqual({ updated: 1 });
    expect(
      (await call("get", "driver", "/api/notifications/unread-count")).body.data
        .count,
    ).toBe(0);
    // The other user's notification is untouched.
    expect(
      (await db("notifications").where({ id: theirs }).first()).read_at,
    ).toBeNull();
  });

  it("needs a signed-in tenant user", async () => {
    expect((await request(app()).get("/api/notifications")).status).toBe(401);
  });
});

describe("preferences", () => {
  it("returns defaults, stores choices and refuses turning off a locked channel", async () => {
    const initial = await call(
      "get",
      "driver",
      "/api/notifications/preferences",
    );
    const critical = initial.body.data.events.find(
      (e: { eventCode: string }) => e.eventCode === "ALERT_CRITICAL",
    );
    expect(critical).toMatchObject({
      channels: { IN_APP: true, SMS: true, EMAIL: false },
      locked: ["IN_APP"],
    });

    const put = await call(
      "put",
      "driver",
      "/api/notifications/preferences",
    ).send({
      events: [
        { eventCode: "ALERT_CRITICAL", channels: { SMS: false, EMAIL: true } },
      ],
    });
    expect(put.status).toBe(200);
    const updated = put.body.data.events.find(
      (e: { eventCode: string }) => e.eventCode === "ALERT_CRITICAL",
    );
    expect(updated.channels).toMatchObject({
      SMS: false,
      EMAIL: true,
      IN_APP: true,
    });

    const locked = await call(
      "put",
      "driver",
      "/api/notifications/preferences",
    ).send({
      events: [{ eventCode: "ALERT_CRITICAL", channels: { IN_APP: false } }],
    });
    expect(locked.status).toBe(400);
    expect(locked.body.error.messageKey).toBe("notification.preferenceLocked");
    const unknown = await call(
      "put",
      "driver",
      "/api/notifications/preferences",
    ).send({
      events: [{ eventCode: "NOPE", channels: { SMS: false } }],
    });
    expect(unknown.status).toBe(400);
  });

  const offered = async (who: string) =>
    (await call("get", who, "/api/notifications/preferences")).body.data
      .channels;
  const smsOff = { notificationDefaults: { smsEnabled: false } };

  it("offers every channel the organisation sends", async () => {
    expect(await offered("admin")).toEqual(["IN_APP", "PUSH", "SMS", "EMAIL"]);
  });

  it("drops a channel the organisation switched off, refuses turning it on and keeps stored choices", async () => {
    await db("organizations")
      .where({ id: orgId })
      .update({ default_settings: JSON.stringify(smsOff) });
    await db("notification_preferences").insert({
      organization_id: orgId,
      user_id: users.admin,
      event_code: "ALERT_CRITICAL",
      channel: "SMS",
      enabled: true,
    });
    expect(await offered("admin")).toEqual(["IN_APP", "PUSH", "EMAIL"]);
    expect(await offered("sitea")).toEqual(["IN_APP", "PUSH", "EMAIL"]);

    const on = await call(
      "put",
      "admin",
      "/api/notifications/preferences",
    ).send({
      events: [{ eventCode: "ALERT_WARNING", channels: { SMS: true } }],
    });
    expect(on.status).toBe(400);
    expect(on.body.error.messageKey).toBe("notification.channelUnavailable");
    expect(on.body.error).toMatchObject({
      eventCode: "ALERT_WARNING",
      channel: "SMS",
    });

    // Turning an unavailable channel off, or an offered one on, is fine.
    const ok = await call(
      "put",
      "admin",
      "/api/notifications/preferences",
    ).send({
      events: [
        { eventCode: "ALERT_WARNING", channels: { SMS: false, EMAIL: true } },
      ],
    });
    expect(ok.status).toBe(200);
    expect(ok.body.data.channels).toEqual(["IN_APP", "PUSH", "EMAIL"]);
    // The choice stored before SMS was switched off survives.
    expect(
      await db("notification_preferences").where({
        user_id: users.admin,
        event_code: "ALERT_CRITICAL",
        channel: "SMS",
      }),
    ).toMatchObject([{ enabled: true }]);
  });

  it("follows the switches of the caller's own sites", async () => {
    await db("organizations")
      .where({ id: orgId })
      .update({ default_settings: JSON.stringify(smsOff) });
    await db("sites")
      .where({ id: siteA })
      .update({
        settings: JSON.stringify({
          notificationDefaults: { smsEnabled: true, pushEnabled: false },
        }),
      });
    // Site A sends SMS but not push; site B follows the org (no SMS).
    expect(await offered("sitea")).toEqual(["IN_APP", "SMS", "EMAIL"]);
    expect(await offered("siteb")).toEqual(["IN_APP", "PUSH", "EMAIL"]);
    // An ORG-wide user hears from every site and from site-less events.
    expect(await offered("admin")).toEqual(["IN_APP", "PUSH", "SMS", "EMAIL"]);
    const refused = await call(
      "put",
      "siteb",
      "/api/notifications/preferences",
    ).send({
      events: [{ eventCode: "ALERT_CRITICAL", channels: { SMS: true } }],
    });
    expect(refused.status).toBe(400);
  });
});

describe("push tokens", () => {
  it("registers, re-registers and removes the caller's token", async () => {
    const token = "fcm-token-0123456789";
    const add = await call(
      "post",
      "driver",
      "/api/notifications/push-tokens",
    ).send({
      token,
      platform: "android",
    });
    expect(add.status).toBe(204);
    await call("post", "driver", "/api/notifications/push-tokens").send({
      token,
      platform: "android",
    });
    expect(
      await db("user_push_tokens").where({ user_id: users.driver }),
    ).toHaveLength(1);
    // Another user registering the same device token takes it over.
    await call("post", "admin", "/api/notifications/push-tokens").send({
      token,
      platform: "android",
    });
    expect(await db("user_push_tokens")).toMatchObject([
      { user_id: users.admin },
    ]);
    const remove = await call(
      "delete",
      "admin",
      "/api/notifications/push-tokens",
    ).send({
      token,
    });
    expect(remove.status).toBe(204);
    expect(await db("user_push_tokens")).toHaveLength(0);
    expect(
      (
        await call("post", "driver", "/api/notifications/push-tokens").send({
          token: "x",
          platform: "android",
        })
      ).status,
    ).toBe(400);
  });
});

describe("fan-out", () => {
  const notify = (
    fields: Partial<
      Parameters<ReturnType<typeof createNotifier>["notify"]>[0]
    > = {},
  ) =>
    createNotifier(db, createEntitlementsProvider(db), 3).notify({
      orgId,
      eventCode: "ALERT_CRITICAL",
      severity: "CRITICAL",
      siteId: siteA,
      tripId: null,
      alertId,
      dedupeKey: `alert:${alertId}`,
      params: { alertType: "SOS" },
      channels: ["IN_APP", "SMS"],
      staffPermission: "alert.view",
      includeGuardians: false,
      ...fields,
    });

  it("reaches staff at the site, respects preferences and is idempotent per event", async () => {
    await db("notification_preferences").insert({
      organization_id: orgId,
      user_id: users.sitea,
      event_code: "ALERT_CRITICAL",
      channel: "SMS",
      enabled: false,
    });
    const result = await notify();
    expect(result.staffUserIds.sort()).toEqual(
      [users.admin, users.sitea].sort(),
    );
    expect(result.notifications).toHaveLength(2);
    const sms = await db("notification_deliveries").where({ channel: "SMS" });
    expect(sms.map((d) => d.user_id)).toEqual([users.admin]);

    const again = await notify();
    expect(again.notifications).toHaveLength(0);
    expect(again.deliveries).toBe(0);
    expect(await db("notifications")).toHaveLength(2);
  });

  it("honours the site's SMS switch and only ORG grants for a site-less event", async () => {
    await db("sites")
      .where({ id: siteA })
      .update({
        settings: JSON.stringify({
          notificationDefaults: { smsEnabled: false },
        }),
      });
    await notify();
    expect(await db("notification_deliveries")).toHaveLength(0);
    const siteless = await notify({ siteId: null, dedupeKey: "other" });
    expect(siteless.staffUserIds).toEqual([users.admin]);
  });
});

describe("delivery worker", () => {
  function worker(
    sms: (phone: string, text: string) => Promise<{ messageId: string | null }>,
  ) {
    const sent: { phone: string; text: string }[] = [];
    const mails: MailMessage[] = [];
    const pushes: PushMessage[] = [];
    const w = createDeliveryWorker({
      db,
      sms: {
        async send(phone, text) {
          sent.push({ phone, text });
          return sms(phone, text);
        },
      },
      mail: {
        async send(m) {
          mails.push(m);
        },
      },
      push: {
        async send(m) {
          pushes.push(m);
          return { accepted: 1, invalidTokens: ["stale-token-0000"] };
        },
      },
      logger: pino({ level: "silent" }),
      intervalMs: 1000,
      batchSize: 10,
    });
    return { w, sent, mails, pushes };
  }

  it("sends with a rendered template, retries with backoff, then fails", async () => {
    const ok = await seedDelivery(users.admin, "SMS");
    const flaky = await seedDelivery(users.sitea, "SMS");
    let calls = 0;
    const { w, sent } = worker(async (phone) => {
      calls += 1;
      if (phone === "+919800000002") throw new Error("provider down");
      return { messageId: `m-${calls}` };
    });
    expect(await w.runOnce()).toBe(2);
    const okRow = await db("notification_deliveries").where({ id: ok }).first();
    expect(okRow).toMatchObject({ status: "SENT", attempts: 1 });
    expect(okRow.provider_message_id).toMatch(/^m-/);
    expect(sent.find((s) => s.phone === "+919800000001")?.text).toContain(
      "KA01AA0001",
    );

    let row = await db("notification_deliveries").where({ id: flaky }).first();
    expect(row).toMatchObject({
      status: "PENDING",
      attempts: 1,
      last_error: "provider.Error",
    });
    expect(new Date(row.next_attempt_at).getTime()).toBeGreaterThan(
      Date.now() + 20_000,
    );
    expect(await w.runOnce()).toBe(0); // not due yet

    await db("notification_deliveries")
      .where({ id: flaky })
      .update({ next_attempt_at: new Date() });
    await w.runOnce();
    row = await db("notification_deliveries").where({ id: flaky }).first();
    expect(row).toMatchObject({ status: "FAILED", attempts: 2 });
    expect(w.stats).toMatchObject({ sent: 1, retried: 1, failed: 1 });
  });

  it("skips unreachable recipients, sends email and push, forgets invalid tokens", async () => {
    await seedDelivery(users.driver, "SMS"); // driver has no phone
    await seedDelivery(users.admin, "EMAIL");
    await seedDelivery(users.admin, "PUSH");
    await db("user_push_tokens").insert([
      {
        organization_id: orgId,
        user_id: users.admin,
        token: "good-token-0000",
        platform: "android",
      },
      {
        organization_id: orgId,
        user_id: users.admin,
        token: "stale-token-0000",
        platform: "android",
      },
    ]);
    const { w, mails, pushes } = worker(async () => ({ messageId: null }));
    await w.runOnce();
    const rows = await db("notification_deliveries").orderBy("channel");
    expect(rows.map((r) => [r.channel, r.status])).toEqual([
      ["EMAIL", "SENT"],
      ["PUSH", "SENT"],
      ["SMS", "SKIPPED"],
    ]);
    expect(mails[0]).toMatchObject({ to: "admin@alpha.test" });
    expect(mails[0].subject.length).toBeGreaterThan(0);
    expect(pushes[0].targets.map((t) => t.token).sort()).toEqual([
      "good-token-0000",
      "stale-token-0000",
    ]);
    expect(pushes[0].data).toMatchObject({ alertId });
    expect(await db("user_push_tokens").pluck("token")).toEqual([
      "good-token-0000",
    ]);
  });

  it("lets concurrent workers claim disjoint rows (SKIP LOCKED) and reclaims expired leases", async () => {
    for (let i = 0; i < 6; i += 1) await seedDelivery(users.admin, "SMS");
    const a = worker(async () => ({ messageId: randomUUID() }));
    const b = worker(async () => ({ messageId: randomUUID() }));
    const [na, nb] = await Promise.all([a.w.runOnce(), b.w.runOnce()]);
    expect(na + nb).toBe(6);
    expect(a.sent.length + b.sent.length).toBe(6);
    expect(
      await db("notification_deliveries").where({ status: "SENT" }),
    ).toHaveLength(6);

    const stuck = await seedDelivery(users.admin, "SMS", {
      status: "SENDING",
      attempts: 1,
      locked_until: new Date(Date.now() - 1000),
    });
    await a.w.runOnce();
    expect(
      (await db("notification_deliveries").where({ id: stuck }).first()).status,
    ).toBe("SENT");
  });
});

describe("delivery outbox claim", () => {
  it("never resends a stuck row that used its last attempt: it is marked FAILED", async () => {
    const exhausted = await seedDelivery(users.admin, "SMS", {
      status: "SENDING",
      attempts: 2, // max_attempts is 2
      locked_until: new Date(Date.now() - 1000),
    });
    const retryable = await seedDelivery(users.sitea, "SMS", {
      status: "SENDING",
      attempts: 1,
      locked_until: new Date(Date.now() - 1000),
    });
    const sent: string[] = [];
    const w = createDeliveryWorker({
      db,
      sms: {
        async send(phone) {
          sent.push(phone);
          return { messageId: randomUUID() };
        },
      },
      mail: { async send() {} },
      push: {
        async send() {
          return { accepted: 0, invalidTokens: [] };
        },
      },
      logger: pino({ level: "silent" }),
      intervalMs: 1000,
      batchSize: 10,
    });

    expect(await w.runOnce()).toBe(1);
    expect(sent).toEqual(["+919800000002"]);
    expect(
      await db("notification_deliveries").where({ id: exhausted }).first(),
    ).toMatchObject({
      status: "FAILED",
      attempts: 2,
      locked_until: null,
      last_error: "lease.expired",
    });
    expect(
      await db("notification_deliveries").where({ id: retryable }).first(),
    ).toMatchObject({ status: "SENT", attempts: 2 });
  });
});

describe("POST /api/webhooks/sms", () => {
  const body = (messageId: string, status = "delivered") =>
    JSON.stringify({ messageId, status });
  const send = (raw: string, headers: Record<string, string>) =>
    request(app())
      .post("/api/webhooks/sms")
      .set("Content-Type", "application/json")
      .set(headers)
      .send(raw);
  const signed = (raw: string, ts = String(Math.floor(Date.now() / 1000))) => ({
    "x-bustrack-timestamp": ts,
    "x-bustrack-signature": `sha256=${signWebhook(SECRET, ts, raw)}`,
  });

  it("fails closed when no secret is configured", async () => {
    const raw = body("m-1");
    const res = await send(raw, signed(raw));
    expect(res.status).toBe(503);
    expect(res.body.error.messageKey).toBe("notification.webhookDisabled");
  });

  it("checks the HMAC and timestamp, then moves SENT to DELIVERED once", async () => {
    setConfig({ ...testConfig(), smsWebhookSecret: SECRET });
    const id = await seedDelivery(users.admin, "SMS", {
      status: "SENT",
      attempts: 1,
      provider_message_id: "m-42",
    });
    const raw = body("m-42");

    expect((await send(raw, {})).status).toBe(401);
    const tampered = signed(raw);
    expect((await send(body("m-43"), tampered)).status).toBe(401);
    const wrong = {
      ...signed(raw),
      "x-bustrack-signature": "sha256=" + "0".repeat(64),
    };
    expect((await send(raw, wrong)).status).toBe(401);
    const stale = String(Math.floor(Date.now() / 1000) - 3600);
    expect((await send(raw, signed(raw, stale))).status).toBe(401);
    expect(
      (await db("notification_deliveries").where({ id }).first()).status,
    ).toBe("SENT");

    const ok = await send(raw, signed(raw));
    expect(ok.status).toBe(200);
    expect(ok.body.data).toEqual({ updated: true });
    expect(
      (await db("notification_deliveries").where({ id }).first()).status,
    ).toBe("DELIVERED");
    // A late "failed" can't move it backwards; unknown ids are ignored.
    const late = body("m-42", "failed");
    expect((await send(late, signed(late))).body.data).toEqual({
      updated: false,
    });
    const unknown = body("nope");
    expect((await send(unknown, signed(unknown))).status).toBe(200);
  });
});

describe("/api/notification-templates", () => {
  it("lists system templates and lets an org-wide admin override and revert one", async () => {
    const list = await call("get", "admin", "/api/notification-templates");
    expect(list.status).toBe(200);
    const sms = list.body.data.find(
      (t: { eventCode: string; channel: string }) =>
        t.eventCode === "ALERT_CRITICAL" && t.channel === "SMS",
    );
    expect(sms).toMatchObject({ language: "en", custom: false });

    const path = "/api/notification-templates/ALERT_CRITICAL/SMS/en";
    const put = await call("put", "admin", path).send({
      body: "{{type}} on {{vehicle}}",
    });
    expect(put.status).toBe(200);
    expect(put.body.data).toMatchObject({
      custom: true,
      body: "{{type}} on {{vehicle}}",
    });
    const bad = await call("put", "admin", path).send({ body: "{{password}}" });
    expect(bad.status).toBe(400);
    expect(bad.body.error).toMatchObject({
      messageKey: "notification.templateInvalid",
      unknown: ["password"],
    });
    expect((await call("put", "sitea", path).send({ body: "x" })).status).toBe(
      403,
    );
    expect((await call("delete", "admin", path)).status).toBe(204);
    expect((await call("delete", "admin", path)).status).toBe(404);
  });

  it("stores a 19-digit DLT template id on SMS templates only and sends it with the SMS", async () => {
    const path = "/api/notification-templates/ALERT_CRITICAL/SMS/en";
    const list = await call("get", "admin", "/api/notification-templates");
    for (const item of list.body.data) {
      expect(Object.keys(item).sort()).toEqual([
        "body",
        "channel",
        "custom",
        "dltTemplateId",
        "eventCode",
        "language",
        "subject",
        "variables",
      ]);
      expect(item.dltTemplateId).toBeNull();
    }
    const dlt = "1207161234567890123";
    const put = await call("put", "admin", path).send({
      body: "{{type}} on {{vehicle}}",
      dltTemplateId: dlt,
    });
    expect(put.status).toBe(200);
    expect(put.body.data).toMatchObject({ custom: true, dltTemplateId: dlt });
    // Omitted: the id stays; null clears it.
    const kept = await call("put", "admin", path).send({ body: "{{type}}" });
    expect(kept.body.data.dltTemplateId).toBe(dlt);
    for (const bad of ["123", "12071612345678901234", "120716123456789012a"]) {
      expect(
        (
          await call("put", "admin", path).send({
            body: "x",
            dltTemplateId: bad,
          })
        ).status,
      ).toBe(400);
    }
    const email = await call(
      "put",
      "admin",
      "/api/notification-templates/ALERT_CRITICAL/EMAIL/en",
    ).send({ subject: "s", body: "b", dltTemplateId: dlt });
    expect(email.status).toBe(400);
    expect(email.body.error).toMatchObject({
      messageKey: "notification.templateInvalid",
      field: "dltTemplateId",
    });
    expect(
      (
        await call(
          "put",
          "admin",
          "/api/notification-templates/ALERT_CRITICAL/EMAIL/en",
        ).send({ subject: "s", body: "b", dltTemplateId: null })
      ).status,
    ).toBe(200);

    const options: unknown[] = [];
    await seedDelivery(users.admin, "SMS");
    await createDeliveryWorker({
      db,
      sms: {
        async send(_phone, _text, opts) {
          options.push(opts);
          return { messageId: "m-dlt" };
        },
      },
      mail: { async send() {} },
      push: { send: async () => ({ accepted: 0, invalidTokens: [] }) },
      logger: pino({ level: "silent" }),
      intervalMs: 1000,
      batchSize: 10,
    }).runOnce();
    expect(options).toEqual([{ dltTemplateId: dlt }]);

    const cleared = await call("put", "admin", path).send({
      body: "{{type}}",
      dltTemplateId: null,
    });
    expect(cleared.body.data.dltTemplateId).toBeNull();
  });
});
