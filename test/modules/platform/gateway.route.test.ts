import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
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
import { setConfig } from "../../../src/config.js";
import {
  cleanDb,
  closeTestDb,
  openTestDb,
  testConfig,
} from "../../helpers/db.js";
import {
  bearer,
  login,
  platformLogin,
  seedOrg,
  seedPlatformUser,
  seedUser,
} from "../../helpers/fixtures.js";

let db: Knex;
let ops: string;
let gateway: Server;
let gatewayUrl: string;
let lastPath = "";
const TOKEN = "test-gateway-admin-token";
const app = () => createApp({ db });

/** A stand-in for GPS-ProtocolServer's admin HTTP server. */
function startFakeGateway(): Promise<void> {
  gateway = createServer((req, res) => {
    lastPath = req.url ?? "";
    // Like the real gateway: everything but /health needs the admin token.
    if (
      !req.url?.startsWith("/health") &&
      req.headers.authorization !== `Bearer ${TOKEN}`
    ) {
      res.writeHead(401, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "unauthorized" }));
      return;
    }
    const url = new URL(req.url ?? "/", "http://gw");
    const body =
      url.pathname === "/health"
        ? { ok: true, redis: true }
        : url.pathname === "/metrics"
          ? { packetsReceived: 42, onlineSessions: 1 }
          : url.pathname === "/sessions"
            ? { data: [{ imei: "860000000000001", protocol: "GT06N" }] }
            : url.pathname === "/events"
              ? { data: [{ id: "1-0", imei: "860000000000001" }] }
              : null;
    res.writeHead(body ? 200 : 500, { "content-type": "application/json" });
    res.end(JSON.stringify(body ?? { error: "internal" }));
  });
  return new Promise((resolve) =>
    gateway.listen(0, "127.0.0.1", () => {
      gatewayUrl = `http://127.0.0.1:${(gateway.address() as AddressInfo).port}`;
      resolve();
    }),
  );
}

beforeAll(async () => {
  db = await openTestDb();
  await startFakeGateway();
});
beforeEach(async () => {
  setConfig({
    ...testConfig(),
    gatewayAdminUrl: gatewayUrl,
    gatewayAdminToken: TOKEN,
  });
  await seedPlatformUser(db, "ops@bustrack.test", {
    role: "OPS",
    permissions: ["platform.device.manage"],
  });
  ops = (await platformLogin(app(), "ops@bustrack.test")).accessToken;
});
afterEach(() => cleanDb(db));
afterAll(async () => {
  await new Promise((resolve) => gateway.close(resolve));
  await closeTestDb(db);
});

const get = (path: string, token = ops) =>
  request(app()).get(`/api/platform/gateway${path}`).set(bearer(token));

describe("gateway admin proxy (review C9)", () => {
  it("relays health, metrics, sessions and events from the gateway", async () => {
    expect((await get("/health")).body.data).toEqual({ ok: true, redis: true });
    expect((await get("/metrics")).body.data).toMatchObject({
      packetsReceived: 42,
    });
    expect((await get("/sessions")).body.data).toEqual([
      { imei: "860000000000001", protocol: "GT06N" },
    ]);
    const events = await get("/events?stream=alarms&count=10");
    expect(events.body.data).toHaveLength(1);
    expect(lastPath).toBe("/events?stream=alarms&count=10");
  });

  it("validates the stream and count", async () => {
    expect((await get("/events?stream=bogus")).status).toBe(400);
    expect((await get("/events?count=500")).status).toBe(400);
  });

  it("sends the admin token and relays the lbs stream", async () => {
    const lbs = await get("/events?stream=lbs&count=5");
    expect(lbs.status).toBe(200);
    expect(lastPath).toBe("/events?stream=lbs&count=5");

    setConfig({ ...testConfig(), gatewayAdminUrl: gatewayUrl });
    const noToken = await get("/metrics");
    expect(noToken.status).toBe(502);
    expect(noToken.body.error.messageKey).toBe("platform.gatewayUnavailable");
  });

  it("says when the gateway isn't configured or doesn't answer", async () => {
    setConfig({ ...testConfig(), gatewayAdminUrl: null });
    const missing = await get("/health");
    expect(missing.status).toBe(503);
    expect(missing.body.error.messageKey).toBe("platform.gatewayNotConfigured");

    setConfig({ ...testConfig(), gatewayAdminUrl: "http://127.0.0.1:1" });
    const down = await get("/metrics");
    expect(down.status).toBe(502);
    expect(down.body.error.messageKey).toBe("platform.gatewayUnavailable");
  });

  it("is for platform staff with platform.device.manage only", async () => {
    await seedPlatformUser(db, "fin@bustrack.test", {
      permissions: ["platform.billing.manage"],
    });
    const fin = (await platformLogin(app(), "fin@bustrack.test")).accessToken;
    const orgId = await seedOrg(db, "alpha");
    await seedUser(db, orgId, {
      email: "o@alpha.test",
      roles: [{ role: "org_admin" }],
    });
    const tenant = (await login(app(), "alpha", "o@alpha.test")).accessToken;
    for (const path of ["/health", "/metrics", "/sessions", "/events"]) {
      expect((await get(path, fin)).body.error.messageKey).toBe(
        "auth.forbidden",
      );
      expect((await get(path, tenant)).body.error.messageKey).toBe(
        "auth.wrongAudience",
      );
      expect(
        (await request(app()).get(`/api/platform/gateway${path}`)).status,
      ).toBe(401);
    }
  });
});
