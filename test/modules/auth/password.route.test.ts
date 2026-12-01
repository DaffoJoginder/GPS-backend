import request from "supertest";
import type { Knex } from "knex";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { createApp } from "../../../src/app.js";
import { LogMailProvider } from "../../../src/core/mail/index.js";
import { randomToken, sha256 } from "../../../src/core/crypto/index.js";
import { cleanDb, closeTestDb, openTestDb } from "../../helpers/db.js";
import {
  PASSWORD,
  bearer,
  login,
  seedOrg,
  seedPlatformUser,
  seedUser,
} from "../../helpers/fixtures.js";

let db: Knex;
const app = () => createApp({ db });

beforeAll(async () => {
  db = await openTestDb();
});
afterEach(async () => {
  vi.restoreAllMocks();
  await cleanDb(db);
});
afterAll(() => closeTestDb(db));

/** Asks for a reset link and returns the token from the mail that was "sent" (if any). */
async function forgot(
  body: Record<string, unknown>,
  path = "/api/auth/password/forgot",
) {
  const send = vi.spyOn(LogMailProvider.prototype, "send");
  const res = await request(app()).post(path).send(body);
  const text = send.mock.calls.at(-1)?.[0].text;
  send.mockRestore();
  return { res, text, token: text?.match(/token=([\w-]+)/)?.[1] };
}

const reset = (token: string, password: string) =>
  request(app()).post("/api/auth/password/reset").send({ token, password });

describe("password reset", () => {
  it("mails a link for a known account and answers the same for an unknown one", async () => {
    const orgId = await seedOrg(db, "alpha");
    await seedUser(db, orgId, { email: "a@alpha.test" });

    const known = await forgot({
      orgSlug: "alpha",
      identifier: "a@alpha.test",
    });
    const unknown = await forgot({
      orgSlug: "alpha",
      identifier: "ghost@alpha.test",
    });
    const otherOrg = await forgot({
      orgSlug: "beta",
      identifier: "a@alpha.test",
    });

    for (const { res } of [known, unknown, otherOrg]) {
      expect(res.status).toBe(202);
      expect(res.body.data).toEqual({ sent: true });
    }
    expect(known.token).toBeTruthy();
    expect(known.text).not.toContain("audience=");
    expect(unknown.token).toBeUndefined();
    expect(otherOrg.token).toBeUndefined();
  });

  it("answers a known account the same when the mail provider fails or is slow (no enumeration)", async () => {
    const orgId = await seedOrg(db, "alpha");
    await seedUser(db, orgId, { email: "a@alpha.test" });
    await seedUser(db, orgId, { email: "b@alpha.test" });
    const send = vi
      .spyOn(LogMailProvider.prototype, "send")
      .mockRejectedValueOnce(new Error("provider down"))
      .mockImplementationOnce(
        () => new Promise((resolve) => setTimeout(resolve, 3000)),
      );
    const ask = (identifier: string) =>
      request(app())
        .post("/api/auth/password/forgot")
        .send({ orgSlug: "alpha", identifier });

    const failed = await ask("a@alpha.test");
    expect(failed.status).toBe(202);
    expect(failed.body.data).toEqual({ sent: true });

    const started = Date.now();
    const slow = await ask("b@alpha.test");
    expect(slow.status).toBe(202);
    expect(Date.now() - started).toBeLessThan(2000);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("sets the new password, bumps the token version and signs every session out", async () => {
    const orgId = await seedOrg(db, "alpha");
    await seedUser(db, orgId, {
      email: "a@alpha.test",
      roles: [{ role: "driver" }],
    });
    const session = await login(app(), "alpha", "a@alpha.test");
    const { token } = await forgot({
      orgSlug: "alpha",
      identifier: "a@alpha.test",
    });

    expect((await reset(token!, "NewPassw0rd")).status).toBe(204);

    expect(
      (
        await request(app())
          .get("/api/auth/me")
          .set(bearer(session.accessToken))
      ).status,
    ).toBe(401);
    expect(
      (
        await request(app())
          .post("/api/auth/refresh")
          .set("Cookie", session.cookie)
      ).status,
    ).toBe(401);
    expect(
      (
        await request(app()).post("/api/auth/login").send({
          orgSlug: "alpha",
          identifier: "a@alpha.test",
          password: PASSWORD,
        })
      ).status,
    ).toBe(401);
    await login(app(), "alpha", "a@alpha.test", "NewPassw0rd");
  });

  it("uses a token once, even when two requests race", async () => {
    const orgId = await seedOrg(db, "alpha");
    await seedUser(db, orgId, { email: "a@alpha.test" });
    const { token } = await forgot({
      orgSlug: "alpha",
      identifier: "a@alpha.test",
    });

    const results = await Promise.all([
      reset(token!, "NewPassw0rd1"),
      reset(token!, "NewPassw0rd2"),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([204, 400]);
    const again = await reset(token!, "NewPassw0rd3");
    expect(again.body.error.messageKey).toBe("auth.resetTokenInvalid");
  });

  it("refuses an expired token and a weak password", async () => {
    const orgId = await seedOrg(db, "alpha");
    await seedUser(db, orgId, { email: "a@alpha.test" });
    const { token } = await forgot({
      orgSlug: "alpha",
      identifier: "a@alpha.test",
    });

    const weak = await reset(token!, "short");
    expect(weak.status).toBe(400);
    expect(weak.body.error.messageKey).toBe("auth.weakPassword");

    await db("password_resets").update({
      expires_at: new Date(Date.now() - 1000),
    });
    expect((await reset(token!, "NewPassw0rd")).body.error.messageKey).toBe(
      "auth.resetTokenInvalid",
    );
  });

  it("limits reset requests per identifier", async () => {
    const orgId = await seedOrg(db, "alpha");
    await seedUser(db, orgId, { email: "a@alpha.test" });
    for (let i = 0; i < 3; i++) {
      expect(
        (await forgot({ orgSlug: "alpha", identifier: "a@alpha.test" })).res
          .status,
      ).toBe(202);
    }
    expect(
      (await forgot({ orgSlug: "alpha", identifier: "a@alpha.test" })).res
        .status,
    ).toBe(429);
  });

  it("resets a platform user's password through the platform flow", async () => {
    await seedPlatformUser(db, "ops@platform.test");
    const { res, token, text } = await forgot(
      { email: "ops@platform.test" },
      "/api/auth/platform/password/forgot",
    );
    expect(res.status).toBe(202);
    // The link tells the reset page to send staff back to the platform login.
    expect(text).toMatch(/\/reset-password\?token=[\w-]+&audience=platform/);
    expect((await reset(token!, "NewPassw0rd")).status).toBe(204);
    const ok = await request(app())
      .post("/api/auth/platform/login")
      .send({ email: "ops@platform.test", password: "NewPassw0rd" });
    expect(ok.status).toBe(200);
  });
});

describe("POST /api/auth/invite/accept", () => {
  async function invited(expiresInMs = 60_000) {
    const orgId = await seedOrg(db, "alpha");
    const token = randomToken();
    const userId = await seedUser(db, orgId, {
      email: "new@alpha.test",
      status: "INVITED",
      password: null,
      persona: "driver",
      roles: [{ role: "driver" }],
    });
    await db("users")
      .where({ id: userId })
      .update({
        invite_token_hash: sha256(token),
        invite_expires_at: new Date(Date.now() + expiresInMs),
      });
    return { token, userId };
  }

  const accept = (token: string, password = "Welc0mePass") =>
    request(app()).post("/api/auth/invite/accept").send({ token, password });

  it("activates the user, sets the password and signs them in", async () => {
    const { token, userId } = await invited();

    const res = await accept(token);

    expect(res.status).toBe(200);
    expect(res.body.data.persona).toBe("driver");
    const user = await db("users").where({ id: userId }).first();
    expect(user).toMatchObject({ status: "ACTIVE", invite_token_hash: null });
    await login(app(), "alpha", "new@alpha.test", "Welc0mePass");
  });

  it("records the acceptance as the invitee's first sign-in (AUTH_LOGIN)", async () => {
    const { token, userId } = await invited();

    expect((await accept(token)).status).toBe(200);
    // A second, refused use records nothing more.
    expect((await accept(token)).status).toBe(400);

    const entries = await db("audit_logs").where({
      action: "AUTH_LOGIN",
      entity_id: userId,
    });
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      actor_type: "USER",
      actor_id: userId,
      entity_type: "user",
      data: { method: "invite" },
    });
  });

  it("accepts an invite once and refuses expired ones", async () => {
    const { token } = await invited();
    expect((await accept(token)).status).toBe(200);
    expect((await accept(token)).body.error.messageKey).toBe(
      "auth.inviteInvalid",
    );

    await cleanDb(db);
    const expired = await invited(-1000);
    expect((await accept(expired.token)).status).toBe(400);
  });

  it("refuses a weak password without consuming the invite", async () => {
    const { token } = await invited();
    expect((await accept(token, "password")).body.error.messageKey).toBe(
      "auth.weakPassword",
    );
    expect((await accept(token)).status).toBe(200);
  });
});
