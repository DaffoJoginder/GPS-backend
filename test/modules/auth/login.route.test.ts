import request from "supertest";
import type { Knex } from "knex";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../../src/app.js";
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
afterEach(() => cleanDb(db));
afterAll(() => closeTestDb(db));

function tenantLogin(body: Record<string, unknown>) {
  return request(app()).post("/api/auth/login").send(body);
}

describe("POST /api/auth/login", () => {
  it("signs a tenant user in: access token in the body, refresh token only in an httpOnly cookie", async () => {
    const orgId = await seedOrg(db, "alpha");
    await seedUser(db, orgId, {
      email: "admin@alpha.test",
      persona: "org_admin",
      roles: [{ role: "org_admin" }],
    });

    const res = await tenantLogin({
      orgSlug: "alpha",
      identifier: "Admin@Alpha.test",
      password: PASSWORD,
    });

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      audience: "tenant",
      persona: "org_admin",
      expiresInSeconds: 900,
    });
    expect(typeof res.body.data.accessToken).toBe("string");
    expect(res.body.data.refreshToken).toBeUndefined();
    const cookie = (res.headers["set-cookie"] as unknown as string[]).find(
      (c) => c.startsWith("refresh_token="),
    )!;
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/Path=\/api\/auth/);
    expect(cookie).toMatch(/SameSite=Lax/);
  });

  it("accepts a phone number as the identifier", async () => {
    const orgId = await seedOrg(db, "alpha");
    await seedUser(db, orgId, {
      email: null,
      phone: "+919800000001",
      roles: [{ role: "org_admin" }],
    });

    const res = await tenantLogin({
      orgSlug: "alpha",
      identifier: "+91 98000-00001",
      password: PASSWORD,
    });
    expect(res.status).toBe(200);
  });

  it("looks the account up only inside the named organisation", async () => {
    const alpha = await seedOrg(db, "alpha");
    const beta = await seedOrg(db, "beta");
    await seedUser(db, alpha, { email: "same@x.test", password: "AlphaPass1" });
    const betaUser = await seedUser(db, beta, {
      email: "same@x.test",
      password: "BetaPass1",
    });

    expect(
      (
        await tenantLogin({
          orgSlug: "alpha",
          identifier: "same@x.test",
          password: "BetaPass1",
        })
      ).status,
    ).toBe(401);
    const res = await tenantLogin({
      orgSlug: "beta",
      identifier: "same@x.test",
      password: "BetaPass1",
    });
    expect(res.status).toBe(200);
    const me = await request(app())
      .get("/api/auth/me")
      .set(bearer(res.body.data.accessToken));
    expect(me.body.data.id).toBe(betaUser);
  });

  it("answers wrong password, unknown user and unknown org identically", async () => {
    const orgId = await seedOrg(db, "alpha");
    await seedUser(db, orgId, { email: "a@alpha.test" });

    const responses = await Promise.all([
      tenantLogin({
        orgSlug: "alpha",
        identifier: "a@alpha.test",
        password: "WrongPass1",
      }),
      tenantLogin({
        orgSlug: "alpha",
        identifier: "nobody@alpha.test",
        password: PASSWORD,
      }),
      tenantLogin({
        orgSlug: "nope",
        identifier: "a@alpha.test",
        password: PASSWORD,
      }),
    ]);
    for (const res of responses) {
      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        success: false,
        error: { messageKey: "auth.invalidCredentials" },
      });
    }
  });

  it("locks an identifier after 5 failures, even for the right password, and for unknown accounts alike", async () => {
    const orgId = await seedOrg(db, "alpha");
    await seedUser(db, orgId, { email: "a@alpha.test" });

    for (const identifier of ["a@alpha.test", "ghost@alpha.test"]) {
      for (let i = 0; i < 5; i++) {
        expect(
          (
            await tenantLogin({
              orgSlug: "alpha",
              identifier,
              password: "WrongPass1",
            })
          ).status,
        ).toBe(401);
      }
      const locked = await tenantLogin({
        orgSlug: "alpha",
        identifier,
        password: PASSWORD,
      });
      expect(locked.status).toBe(423);
      expect(locked.body.error.messageKey).toBe("auth.accountLocked");
      expect(locked.body.error.retryAfterSeconds).toBeGreaterThan(0);
    }
  });

  it("reports an inactive account or suspended organisation only after the password matched", async () => {
    const orgId = await seedOrg(db, "alpha");
    await seedUser(db, orgId, { email: "off@alpha.test", status: "INACTIVE" });
    expect(
      (
        await tenantLogin({
          orgSlug: "alpha",
          identifier: "off@alpha.test",
          password: "WrongPass1",
        })
      ).status,
    ).toBe(401);
    const inactive = await tenantLogin({
      orgSlug: "alpha",
      identifier: "off@alpha.test",
      password: PASSWORD,
    });
    expect(inactive.status).toBe(403);
    expect(inactive.body.error.messageKey).toBe("auth.accountInactive");

    const suspended = await seedOrg(db, "gamma", { status: "SUSPENDED" });
    await seedUser(db, suspended, { email: "u@gamma.test" });
    const res = await tenantLogin({
      orgSlug: "gamma",
      identifier: "u@gamma.test",
      password: PASSWORD,
    });
    expect(res.status).toBe(403);
    expect(res.body.error.messageKey).toBe("auth.orgSuspended");
  });

  it("refuses password sign-in for parents and for invited users", async () => {
    const orgId = await seedOrg(db, "alpha");
    await seedUser(db, orgId, { email: "parent@alpha.test", persona: "rider" });
    await seedUser(db, orgId, { email: "inv@alpha.test", status: "INVITED" });

    for (const identifier of ["parent@alpha.test", "inv@alpha.test"]) {
      const res = await tenantLogin({
        orgSlug: "alpha",
        identifier,
        password: PASSWORD,
      });
      expect(res.status).toBe(401);
      expect(res.body.error.messageKey).toBe("auth.invalidCredentials");
    }
  });

  it("rejects a malformed body with auth.invalidRequest", async () => {
    const res = await tenantLogin({
      identifier: "a@b.test",
      password: PASSWORD,
    });
    expect(res.status).toBe(400);
    expect(res.body.error.messageKey).toBe("auth.invalidRequest");
  });
});

describe("POST /api/auth/platform/login", () => {
  it("signs a platform user in with a platform-audience token", async () => {
    await seedPlatformUser(db, "ops@platform.test");

    const res = await request(app())
      .post("/api/auth/platform/login")
      .send({ email: "OPS@platform.test", password: PASSWORD });

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      audience: "platform",
      persona: null,
    });
    const me = await request(app())
      .get("/api/auth/me")
      .set(bearer(res.body.data.accessToken));
    expect(me.body.data).toMatchObject({
      audience: "platform",
      organization: null,
      platformRole: "SA",
    });
    expect(me.body.data.permissions).toContain("platform.org.manage");
  });

  it("does not accept tenant credentials", async () => {
    const orgId = await seedOrg(db, "alpha");
    await seedUser(db, orgId, { email: "admin@alpha.test" });

    const res = await request(app())
      .post("/api/auth/platform/login")
      .send({ email: "admin@alpha.test", password: PASSWORD });
    expect(res.status).toBe(401);
    expect(res.body.error.messageKey).toBe("auth.invalidCredentials");
  });

  it("locks out after repeated failures", async () => {
    await seedPlatformUser(db, "ops@platform.test");
    for (let i = 0; i < 5; i++) {
      await request(app())
        .post("/api/auth/platform/login")
        .send({ email: "ops@platform.test", password: "nope" });
    }
    const res = await request(app())
      .post("/api/auth/platform/login")
      .send({ email: "ops@platform.test", password: PASSWORD });
    expect(res.status).toBe(423);
  });
});

describe("tenant vs platform audience", () => {
  it("refuses a platform token on tenant routes and a tenant token is never a platform actor", async () => {
    await seedPlatformUser(db, "ops@platform.test");
    const orgId = await seedOrg(db, "alpha");
    await seedUser(db, orgId, {
      email: "admin@alpha.test",
      roles: [{ role: "org_admin" }],
    });

    const platform = await request(app())
      .post("/api/auth/platform/login")
      .send({ email: "ops@platform.test", password: PASSWORD });
    const users = await request(app())
      .get("/api/users")
      .set(bearer(platform.body.data.accessToken));
    expect(users.status).toBe(403);
    expect(users.body.error.messageKey).toBe("auth.wrongAudience");

    const tenant = await login(app(), "alpha", "admin@alpha.test");
    const me = await request(app())
      .get("/api/auth/me")
      .set(bearer(tenant.accessToken));
    expect(me.body.data.audience).toBe("tenant");
  });
});
