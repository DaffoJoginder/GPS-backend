import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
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
import WebSocket from "ws";
import {
  createAuthDeps,
  createRealtimeAuthorizer,
} from "../../../src/api.router.js";
import { createApp } from "../../../src/app.js";
import {
  attachRealtime,
  CLOSE_UNAUTHORIZED,
  MAX_SOCKETS_PER_USER,
  MemoryRealtimeBus,
  type Realtime,
} from "../../../src/core/realtime/index.js";
import { cleanDb, closeTestDb, openTestDb } from "../../helpers/db.js";
import { FakeGeocoder } from "../../helpers/fake-geocoder.js";
import {
  login,
  otpLogin,
  seedOrg,
  seedPassenger,
  seedRoute,
  seedSite,
  seedStop,
  seedTrip,
  seedUser,
  seedVehicle,
} from "../../helpers/fixtures.js";

let db: Knex;
let server: Server;
let realtime: Realtime;
let bus: MemoryRealtimeBus;
let url: string;
let orgId: string;
let betaId: string;
let siteA: string;
let siteB: string;
let betaSite: string;
let vehicleA: string;
let vehicleB: string;
let routeA: string;
let betaRoute: string;
let tripId: string;
const tokens: Record<string, string> = {};
const sockets: WebSocket[] = [];

interface Client {
  ws: WebSocket;
  frames: Record<string, unknown>[];
  next(
    predicate?: (f: Record<string, unknown>) => boolean,
  ): Promise<Record<string, unknown>>;
  send(frame: object): void;
  closed: Promise<number>;
}

function open(): Client {
  const ws = new WebSocket(url);
  sockets.push(ws);
  const frames: Record<string, unknown>[] = [];
  const waiters: {
    predicate: (f: Record<string, unknown>) => boolean;
    resolve: (f: Record<string, unknown>) => void;
  }[] = [];
  ws.on("message", (data) => {
    const frame = JSON.parse(data.toString()) as Record<string, unknown>;
    const i = waiters.findIndex((w) => w.predicate(frame));
    if (i >= 0) waiters.splice(i, 1)[0].resolve(frame);
    else frames.push(frame);
  });
  const opened = new Promise((resolve) => ws.once("open", resolve));
  return {
    ws,
    frames,
    closed: new Promise((resolve) => ws.once("close", (code) => resolve(code))),
    next(predicate = () => true) {
      const i = frames.findIndex(predicate);
      if (i >= 0) return Promise.resolve(frames.splice(i, 1)[0]);
      return new Promise((resolve, reject) => {
        waiters.push({ predicate, resolve });
        setTimeout(() => reject(new Error("no frame")), 2000);
      });
    },
    send(frame) {
      void opened.then(() => ws.send(JSON.stringify(frame)));
    },
  };
}

async function signedIn(who: string): Promise<Client> {
  const client = open();
  client.send({ type: "auth", token: tokens[who] });
  expect(await client.next()).toEqual({ type: "ready" });
  return client;
}

async function join(client: Client, room: string) {
  client.send({ type: "subscribe", room });
  return client.next((f) => f.room === room);
}

beforeAll(async () => {
  db = await openTestDb();
});
beforeEach(async () => {
  orgId = await seedOrg(db, "alpha");
  siteA = await seedSite(db, orgId, "A");
  siteB = await seedSite(db, orgId, "B");
  vehicleA = await seedVehicle(db, orgId, "KA01AA0001", { site_id: siteA });
  vehicleB = await seedVehicle(db, orgId, "KA01BB0002", { site_id: siteB });
  const s1 = await seedStop(db, orgId, siteA, "Gate");
  const s2 = await seedStop(db, orgId, siteA, "Park");
  routeA = await seedRoute(db, orgId, siteA, "M1", [
    [s1, "07:00"],
    [s2, "07:30"],
  ]);
  tripId = await seedTrip(db, orgId, siteA, routeA, {
    status: "IN_PROGRESS",
    vehicle_id: vehicleA,
    started_at: new Date(),
  });

  betaId = await seedOrg(db, "beta");
  betaSite = await seedSite(db, betaId, "X");
  const b1 = await seedStop(db, betaId, betaSite, "B1");
  const b2 = await seedStop(db, betaId, betaSite, "B2");
  betaRoute = await seedRoute(db, betaId, betaSite, "X1", [
    [b1, "07:00"],
    [b2, "07:30"],
  ]);

  const parent = await seedUser(db, orgId, {
    email: null,
    phone: "+919811111111",
    persona: "rider",
    password: null,
    roles: [{ role: "parent" }],
  });
  const rider = await seedPassenger(db, orgId, siteA, "R-1");
  await db("passenger_guardians").insert({
    organization_id: orgId,
    passenger_id: rider,
    user_id: parent,
    relation: "MOTHER",
    is_primary: true,
  });
  await db("passenger_transport").insert({
    organization_id: orgId,
    passenger_id: rider,
    pickup_route_id: routeA,
    pickup_stop_id: s2,
    valid_from: "2026-01-01",
  });
  await seedUser(db, orgId, {
    email: "admin@alpha.test",
    roles: [{ role: "org_admin" }],
  });
  await seedUser(db, orgId, {
    email: "site@alpha.test",
    roles: [{ role: "site_admin", scope: "SITE", siteIds: [siteA] }],
  });
  await seedUser(db, betaId, {
    email: "admin@beta.test",
    roles: [{ role: "org_admin" }],
  });

  const app = createApp({ db, geocoder: new FakeGeocoder() });
  tokens.admin = (await login(app, "alpha", "admin@alpha.test")).accessToken;
  tokens.site = (await login(app, "alpha", "site@alpha.test")).accessToken;
  tokens.beta = (await login(app, "beta", "admin@beta.test")).accessToken;
  tokens.parent = (await otpLogin(app, "alpha", "+919811111111")).accessToken;

  server = createServer(app);
  bus = new MemoryRealtimeBus();
  const { verifier, resolver } = createAuthDeps(db);
  realtime = attachRealtime(server, {
    verifier,
    resolver,
    authorizer: createRealtimeAuthorizer(db),
    subscriber: bus,
    authTimeoutMs: 500,
    revalidateMs: 200,
  });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  url = `ws://127.0.0.1:${(server.address() as AddressInfo).port}/ws`;
});
afterEach(async () => {
  for (const ws of sockets.splice(0)) ws.terminate();
  await realtime.close();
  await new Promise((resolve) => server.close(resolve));
  await cleanDb(db);
});
afterAll(() => closeTestDb(db));

describe("realtime gateway", () => {
  it("forgets a socket that closes while it is signing in, so it never counts toward the cap", async () => {
    const { verifier, resolver } = createAuthDeps(db);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let pending = 0;
    const slowServer = createServer();
    const slow = attachRealtime(slowServer, {
      verifier,
      resolver: {
        resolve: async (claims) => {
          pending += 1;
          await gate;
          return resolver.resolve(claims);
        },
      },
      authorizer: createRealtimeAuthorizer(db),
      subscriber: new MemoryRealtimeBus(),
      authTimeoutMs: 5000,
    });
    await new Promise<void>((resolve) => slowServer.listen(0, resolve));
    const slowUrl = `ws://127.0.0.1:${(slowServer.address() as AddressInfo).port}/ws`;
    const waitFor = async (check: () => boolean) => {
      for (let i = 0; i < 100 && !check(); i += 1) {
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
    };
    try {
      // Fill the per-user cap with sockets that drop mid-sign-in.
      const dropped: WebSocket[] = [];
      for (let i = 0; i < MAX_SOCKETS_PER_USER; i += 1) {
        const ws = new WebSocket(slowUrl);
        await new Promise((resolve) => ws.once("open", resolve));
        ws.send(JSON.stringify({ type: "auth", token: tokens.admin }));
        dropped.push(ws);
      }
      await waitFor(() => pending === MAX_SOCKETS_PER_USER);
      const closes = dropped.map(
        (ws) => new Promise((resolve) => ws.once("close", resolve)),
      );
      for (const ws of dropped) ws.terminate();
      await Promise.all(closes);
      await new Promise((resolve) => setTimeout(resolve, 50)); // server sees the closes
      release();
      await new Promise((resolve) => setTimeout(resolve, 50)); // stale sign-ins finish

      // A real socket for the same user still gets in.
      const ws = new WebSocket(slowUrl);
      sockets.push(ws);
      const reply = new Promise<string>((resolve) => {
        ws.once("message", (data) => resolve(data.toString()));
        ws.once("close", (code) => resolve(`closed ${code}`));
      });
      await new Promise((resolve) => ws.once("open", resolve));
      ws.send(JSON.stringify({ type: "auth", token: tokens.admin }));
      expect(JSON.parse(await reply)).toEqual({ type: "ready" });
    } finally {
      await slow.close();
      await new Promise((resolve) => slowServer.close(resolve));
    }
  });
  it("closes a socket that doesn't sign in, or signs in with a bad token", async () => {
    const silent = open();
    expect(await silent.closed).toBe(CLOSE_UNAUTHORIZED);
    const bad = open();
    bad.send({ type: "auth", token: "nope" });
    expect(await bad.closed).toBe(CLOSE_UNAUTHORIZED);
  });

  it("lets an org admin join their org, sites, vehicles and routes", async () => {
    const c = await signedIn("admin");
    for (const room of [
      `org:${orgId}`,
      `site:${siteB}`,
      `vehicle:${vehicleB}`,
      `route:${routeA}`,
    ]) {
      expect(await join(c, room)).toEqual({ type: "subscribed", room });
    }
  });

  it("denies every room of another organisation (review C3)", async () => {
    const c = await signedIn("admin");
    for (const room of [
      `org:${betaId}`,
      `site:${betaSite}`,
      `route:${betaRoute}`,
    ]) {
      expect(await join(c, room)).toEqual({
        type: "error",
        code: "realtime.roomDenied",
        room,
      });
    }
    expect(await join(c, "school:abc")).toMatchObject({
      code: "realtime.roomInvalid",
    });
  });

  it("keeps a site-scoped admin to their sites", async () => {
    const c = await signedIn("site");
    expect((await join(c, `org:${orgId}`)).code).toBe("realtime.roomDenied");
    expect((await join(c, `site:${siteB}`)).code).toBe("realtime.roomDenied");
    expect((await join(c, `vehicle:${vehicleB}`)).code).toBe(
      "realtime.roomDenied",
    );
    expect((await join(c, `site:${siteA}`)).type).toBe("subscribed");
  });

  it("lets a parent follow their child's route only while its trip runs", async () => {
    const c = await signedIn("parent");
    expect((await join(c, `org:${orgId}`)).code).toBe("realtime.roomDenied");
    expect((await join(c, `vehicle:${vehicleB}`)).code).toBe(
      "realtime.roomDenied",
    );
    expect((await join(c, `route:${routeA}`)).type).toBe("subscribed");
    expect((await join(c, `vehicle:${vehicleA}`)).type).toBe("subscribed");

    await db("trips")
      .where({ id: tripId })
      .update({ status: "COMPLETED", ended_at: new Date() });
    const revoked = await c.next((f) => f.type === "unsubscribed");
    expect(revoked).toMatchObject({ reason: "realtime.roomRevoked" });
    expect((await join(c, `route:${routeA}`)).code).toBe("realtime.roomDenied");
  });

  it("delivers an event once per socket, only to matching rooms of the same organisation", async () => {
    const admin = await signedIn("admin");
    await join(admin, `org:${orgId}`);
    await join(admin, `vehicle:${vehicleA}`);
    const site = await signedIn("site");
    await join(site, `site:${siteA}`);
    const beta = await signedIn("beta");
    await join(beta, `org:${betaId}`);

    await bus.publish({
      type: "vehicle.position",
      orgId,
      rooms: [`org:${orgId}`, `site:${siteA}`, `vehicle:${vehicleA}`],
      data: { vehicleId: vehicleA },
    });
    // A forged event naming another org's room never crosses organisations.
    await bus.publish({
      type: "vehicle.position",
      orgId,
      rooms: [`org:${betaId}`],
      data: { vehicleId: "forged" },
    });
    await bus.publish({
      type: "vehicle.status",
      orgId,
      rooms: [`site:${siteB}`],
      data: {},
    });

    expect(await admin.next()).toEqual({
      type: "vehicle.position",
      data: { vehicleId: vehicleA },
    });
    expect(await site.next()).toEqual({
      type: "vehicle.position",
      data: { vehicleId: vehicleA },
    });
    await new Promise((r) => setTimeout(r, 100));
    expect(admin.frames).toEqual([]);
    expect(site.frames).toEqual([]);
    expect(beta.frames).toEqual([]);
  });

  it("answers pings and rejects unknown frames", async () => {
    const c = await signedIn("admin");
    c.send({ type: "ping" });
    expect(await c.next()).toEqual({ type: "pong" });
    c.send({ type: "chat" });
    expect(await c.next()).toEqual({ type: "error", code: "frame.invalid" });
  });
});
