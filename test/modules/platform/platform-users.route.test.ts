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
  seedPlatformUser,
  seedUser,
} from "../../helpers/fixtures.js";

let db: Knex;
let saId: string;
let sa: string;
const app = () => createApp({ db });

beforeAll(async () => {
  db = await openTestDb();
});
beforeEach(async () => {
  saId = await seedPlatformUser(db, "sa@bustrack.test", {
    name: "Sasha Super",
  });
  sa = (await platformLogin(app(), "sa@bustrack.test")).accessToken;
});
afterEach(async () => {
  vi.restoreAllMocks();
  await cleanDb(db);
});
afterAll(() => closeTestDb(db));

const invite = (body: object) =>
  request(app()).post("/api/platform/users").set(bearer(sa)).send(body);
const status = (id: string, action: string, token = sa) =>
  request(app())
    .post(`/api/platform/users/${id}/status`)
    .set(bearer(token))
    .send({ action });

describe("platform users", () => {
  it("invites staff with the role's permissions; the invite signs them into the platform", async () => {
    const send = vi.spyOn(LogMailProvider.prototype, "send");
    const res = await invite({
      name: "Olu Ops",
      email: "OLU@bustrack.test",
      role: "OPS",
    });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      email: "olu@bustrack.test",
      role: "OPS",
      status: "INVITED",
      permissions: ["platform.dashboard.view", "platform.device.manage"],
    });

    // No password yet: platform sign-in fails like a wrong password.
    const early = await request(app())
      .post("/api/auth/platform/login")
      .send({ email: "olu@bustrack.test", password: PASSWORD });
    expect(early.status).toBe(401);

    const token = send.mock.calls[0][0].text.match(/token=([\w-]+)/)![1];
    const accepted = await request(app())
      .post("/api/auth/invite/accept")
      .send({ token, password: PASSWORD });
    expect(accepted.status).toBe(200);
    expect(accepted.body.data.audience).toBe("platform");
    const signIn = await db("audit_logs")
      .where({ action: "AUTH_LOGIN", actor_type: "PLATFORM_USER" })
      .whereRaw("data->>'method' = 'invite'")
      .first();
    expect(signIn).toMatchObject({
      organization_id: null,
      data: { method: "invite", audience: "platform" },
    });
    const me = await request(app())
      .get("/api/auth/me")
      .set(bearer(accepted.body.data.accessToken));
    expect(me.body.data).toMatchObject({ platformRole: "OPS" });
    // An invite token is single-use.
    const reuse = await request(app())
      .post("/api/auth/invite/accept")
      .send({ token, password: PASSWORD });
    expect(reuse.body.error.messageKey).toBe("auth.inviteInvalid");
  });

  it("refuses a taken email and lists staff with filters", async () => {
    await seedPlatformUser(db, "fin@bustrack.test", {
      name: "Fiona Finance",
      role: "FINANCE",
    });
    expect(
      (await invite({ name: "X", email: "fin@bustrack.test", role: "OPS" }))
        .body.error.messageKey,
    ).toBe("platform.userEmailTaken");
    const list = await request(app())
      .get("/api/platform/users?role=FINANCE")
      .set(bearer(sa));
    expect(list.body.data.map((u: { name: string }) => u.name)).toEqual([
      "Fiona Finance",
    ]);
    expect(
      (
        await request(app())
          .get("/api/platform/users?search=sasha")
          .set(bearer(sa))
      ).body.meta.total,
    ).toBe(1);
  });

  it("changes a role (and its permissions, effective at once) but never one's own", async () => {
    const id = await seedPlatformUser(db, "ps@bustrack.test", { role: "PS" });
    const ps = (await platformLogin(app(), "ps@bustrack.test")).accessToken;

    const res = await request(app())
      .patch(`/api/platform/users/${id}`)
      .set(bearer(sa))
      .send({ role: "OPS", name: "Pat" });
    expect(res.body.data).toMatchObject({ role: "OPS", name: "Pat" });
    const orgs = await request(app())
      .get("/api/platform/organizations")
      .set(bearer(ps));
    expect(orgs.status).toBe(403);

    const self = await request(app())
      .patch(`/api/platform/users/${saId}`)
      .set(bearer(sa))
      .send({ role: "OPS" });
    expect(self.status).toBe(409);
    expect(self.body.error.messageKey).toBe("platform.cannotChangeSelf");
  });

  it("deactivation signs the user out at once; reactivation restores access", async () => {
    const id = await seedPlatformUser(db, "ops@bustrack.test", { role: "OPS" });
    const ops = await platformLogin(app(), "ops@bustrack.test");

    expect((await status(id, "DEACTIVATE")).body.data.status).toBe("INACTIVE");
    const me = await request(app())
      .get("/api/auth/me")
      .set(bearer(ops.accessToken));
    expect(me.status).toBe(401);
    const refresh = await request(app())
      .post("/api/auth/refresh")
      .set("Cookie", ops.cookie);
    expect(refresh.status).toBe(401);
    expect((await status(id, "DEACTIVATE")).status).toBe(409);

    expect((await status(id, "ACTIVATE")).body.data.status).toBe("ACTIVE");
    await platformLogin(app(), "ops@bustrack.test");
  });

  it("keeps at least one active super admin", async () => {
    // A staff member who may manage users but isn't a super admin.
    await seedPlatformUser(db, "lead@bustrack.test", {
      role: "PS",
      permissions: ["platform.user.manage"],
    });
    const lead = (await platformLogin(app(), "lead@bustrack.test")).accessToken;

    const deactivate = await status(saId, "DEACTIVATE", lead);
    expect(deactivate.status).toBe(409);
    expect(deactivate.body.error.messageKey).toBe("platform.lastSuperAdmin");
    const demote = await request(app())
      .patch(`/api/platform/users/${saId}`)
      .set(bearer(lead))
      .send({ role: "OPS" });
    expect(demote.body.error.messageKey).toBe("platform.lastSuperAdmin");

    // With a second active super admin, either may go.
    await seedPlatformUser(db, "sa2@bustrack.test", { role: "SA" });
    expect((await status(saId, "DEACTIVATE", lead)).status).toBe(200);
  });

  it("resends a pending invite only", async () => {
    const created = await invite({
      name: "I",
      email: "i@bustrack.test",
      role: "PS",
    });
    const resend = await request(app())
      .post(`/api/platform/users/${created.body.data.id}/resend-invite`)
      .set(bearer(sa));
    expect(resend.status).toBe(204);
    const active = await request(app())
      .post(`/api/platform/users/${saId}/resend-invite`)
      .set(bearer(sa));
    expect(active.body.error.messageKey).toBe("platform.userNotInvited");
    expect(
      (await status(created.body.data.id, "ACTIVATE")).body.error.messageKey,
    ).toBe("platform.userInvitePending");
  });

  it("refuses tenant tokens and staff without platform.user.manage", async () => {
    const orgId = await seedOrg(db, "alpha");
    await seedUser(db, orgId, {
      email: "o@alpha.test",
      roles: [{ role: "org_admin" }],
    });
    const tenant = (await login(app(), "alpha", "o@alpha.test")).accessToken;
    await seedPlatformUser(db, "ps@bustrack.test", {
      role: "PS",
      permissions: ["platform.org.manage"],
    });
    const ps = (await platformLogin(app(), "ps@bustrack.test")).accessToken;
    for (const [token, key] of [
      [tenant, "auth.wrongAudience"],
      [ps, "auth.forbidden"],
    ]) {
      for (const [method, path] of [
        ["get", "/api/platform/users"],
        ["post", "/api/platform/users"],
        ["get", `/api/platform/users/${saId}`],
        ["patch", `/api/platform/users/${saId}`],
        ["post", `/api/platform/users/${saId}/status`],
        ["post", `/api/platform/users/${saId}/resend-invite`],
      ] as const) {
        const res = await request(app())[method](path).set(bearer(token));
        expect(res.status).toBe(403);
        expect(res.body.error.messageKey).toBe(key);
      }
    }
  });
});
