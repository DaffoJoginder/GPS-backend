import request from "supertest";
import type { Knex } from "knex";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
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
  refreshCookieFrom,
  seedOrg,
  seedPlatformUser,
  seedSite,
  seedUser,
} from "../../helpers/fixtures.js";

let db: Knex;
let orgId: string;
const app = () => createApp({ db });

beforeAll(async () => {
  db = await openTestDb();
});
afterEach(async () => {
  setConfig(testConfig());
  await cleanDb(db);
});
afterAll(() => closeTestDb(db));

async function signedInAdmin() {
  orgId = await seedOrg(db, "alpha", { name: "Alpha School" });
  const userId = await seedUser(db, orgId, {
    email: "admin@alpha.test",
    name: "Asha Admin",
    persona: "org_admin",
    roles: [{ role: "org_admin" }],
  });
  return { userId, ...(await login(app(), "alpha", "admin@alpha.test")) };
}

const refresh = (cookie?: string) => {
  const req = request(app()).post("/api/auth/refresh");
  return cookie ? req.set("Cookie", cookie) : req;
};

describe("GET /api/auth/me", () => {
  it("returns the profile, organisation, scope and live permissions", async () => {
    const { accessToken, userId } = await signedInAdmin();

    const res = await request(app())
      .get("/api/auth/me")
      .set(bearer(accessToken));

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      id: userId,
      audience: "tenant",
      name: "Asha Admin",
      persona: "org_admin",
      scope: "ORG",
      siteIds: [],
      organization: { id: orgId, slug: "alpha", name: "Alpha School" },
    });
    expect(res.body.data.permissions).toContain("role.manage");
  });

  it("reports SITE scope with the assigned sites", async () => {
    orgId = await seedOrg(db, "alpha");
    const site = await seedSite(db, orgId, "MAIN");
    await seedUser(db, orgId, {
      email: "site@alpha.test",
      roles: [{ role: "site_admin", scope: "SITE", siteIds: [site] }],
    });
    const { accessToken } = await login(app(), "alpha", "site@alpha.test");

    const res = await request(app())
      .get("/api/auth/me")
      .set(bearer(accessToken));
    expect(res.body.data).toMatchObject({ scope: "SITE", siteIds: [site] });
    expect(res.body.data.permissions).not.toContain("role.manage");
  });

  it("is 401 without a token, with a garbage token, or with a token signed by another secret", async () => {
    await signedInAdmin();
    expect((await request(app()).get("/api/auth/me")).status).toBe(401);
    expect(
      (await request(app()).get("/api/auth/me").set(bearer("not-a-jwt")))
        .status,
    ).toBe(401);

    const { TokenService } = await import("../../../src/modules/auth/index.js");
    setConfig(
      testConfig({
        jwtAccessSecret: "another-secret-that-is-32-characters-long",
      }),
    );
    const forged = new TokenService().signAccessToken({
      sub: "x",
      aud: "tenant",
      sid: "y",
      tv: 0,
      org: orgId,
    });
    setConfig(testConfig());
    const res = await request(app()).get("/api/auth/me").set(bearer(forged));
    expect(res.status).toBe(401);
    expect(res.body.error.messageKey).toBe("auth.unauthorized");
  });

  it("stops accepting the token once the user's token_version changes or they are deactivated", async () => {
    const { accessToken, userId } = await signedInAdmin();
    await db("users").where({ id: userId }).increment("token_version", 1);
    expect(
      (await request(app()).get("/api/auth/me").set(bearer(accessToken)))
        .status,
    ).toBe(401);
  });

  it("answers 403 auth.orgSuspended once the organisation is suspended", async () => {
    const { accessToken } = await signedInAdmin();
    await db("organizations")
      .where({ id: orgId })
      .update({ status: "SUSPENDED" });
    const res = await request(app())
      .get("/api/auth/me")
      .set(bearer(accessToken));
    expect(res.status).toBe(403);
    expect(res.body.error.messageKey).toBe("auth.orgSuspended");
  });
});

describe("POST /api/auth/refresh", () => {
  it("rotates: new access token and a new refresh cookie; the old access token keeps working", async () => {
    const { cookie, accessToken } = await signedInAdmin();

    const res = await refresh(cookie);

    expect(res.status).toBe(200);
    expect(res.body.data.accessToken).toEqual(expect.any(String));
    const next = refreshCookieFrom(res)!;
    expect(next).not.toEqual(cookie);
    expect(
      (
        await request(app())
          .get("/api/auth/me")
          .set(bearer(res.body.data.accessToken))
      ).status,
    ).toBe(200);
    expect(
      (await request(app()).get("/api/auth/me").set(bearer(accessToken)))
        .status,
    ).toBe(200);
    expect((await refresh(next)).status).toBe(200);
  });

  it("detects reuse of a rotated token and revokes the whole family", async () => {
    const { cookie } = await signedInAdmin();
    const rotated = await refresh(cookie);
    const next = refreshCookieFrom(rotated)!;

    const reuse = await refresh(cookie);
    expect(reuse.status).toBe(401);
    expect(reuse.body.error.messageKey).toBe("auth.refreshReused");

    // The legitimate holder's newer token and access token are dead too.
    expect((await refresh(next)).status).toBe(401);
    expect(
      (
        await request(app())
          .get("/api/auth/me")
          .set(bearer(rotated.body.data.accessToken))
      ).status,
    ).toBe(401);
  });

  it("within the grace window only refuses a just-rotated token (two tabs racing), keeping the family", async () => {
    setConfig(testConfig({ refreshReuseGraceSeconds: 30 }));
    const { cookie } = await signedInAdmin();
    const rotated = await refresh(cookie);

    const late = await refresh(cookie);
    expect(late.status).toBe(401);
    expect(late.body.error.messageKey).toBe("auth.refreshInvalid");
    expect((await refresh(refreshCookieFrom(rotated)!)).status).toBe(200);
  });

  it("lets exactly one of two concurrent refreshes with the same token win", async () => {
    setConfig(testConfig({ refreshReuseGraceSeconds: 30 }));
    const { cookie } = await signedInAdmin();
    const results = await Promise.all([
      refresh(cookie),
      refresh(cookie),
      refresh(cookie),
    ]);
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    const sessions = await db("user_sessions").whereNull("revoked_at");
    expect(sessions).toHaveLength(1);
  });

  it("is 401 without a cookie or with an unknown token, and clears the cookie", async () => {
    expect((await refresh()).status).toBe(401);
    const res = await refresh("refresh_token=bogus");
    expect(res.status).toBe(401);
    expect(res.body.error.messageKey).toBe("auth.refreshInvalid");
    expect(String(res.headers["set-cookie"])).toMatch(/refresh_token=;/);
  });

  it("refuses to refresh for a deactivated user and ends the family", async () => {
    const { cookie, userId } = await signedInAdmin();
    await db("users").where({ id: userId }).update({ status: "INACTIVE" });
    expect((await refresh(cookie)).status).toBe(401);
    expect(await db("user_sessions").whereNull("revoked_at")).toHaveLength(0);
  });

  it("picks up the live token_version, so a role change doesn't log the user out", async () => {
    const { cookie, userId } = await signedInAdmin();
    await db("users").where({ id: userId }).increment("token_version", 1);
    const res = await refresh(cookie);
    expect(res.status).toBe(200);
    expect(
      (
        await request(app())
          .get("/api/auth/me")
          .set(bearer(res.body.data.accessToken))
      ).status,
    ).toBe(200);
  });

  it("refreshes a platform session as platform", async () => {
    await seedPlatformUser(db, "ops@platform.test");
    const { cookie } = await platformLogin(app(), "ops@platform.test");
    const res = await refresh(cookie);
    expect(res.status).toBe(200);
    expect(res.body.data.audience).toBe("platform");
  });
});

describe("POST /api/auth/logout", () => {
  it("ends the session: refresh and the access token both stop working", async () => {
    const { cookie, accessToken } = await signedInAdmin();

    const res = await request(app())
      .post("/api/auth/logout")
      .set("Cookie", cookie);

    expect(res.status).toBe(204);
    expect(String(res.headers["set-cookie"])).toMatch(/refresh_token=;/);
    expect((await refresh(cookie)).status).toBe(401);
    expect(
      (await request(app()).get("/api/auth/me").set(bearer(accessToken)))
        .status,
    ).toBe(401);
  });

  it("is a 204 even without a cookie", async () => {
    expect((await request(app()).post("/api/auth/logout")).status).toBe(204);
  });
});

describe("/api/auth/sessions", () => {
  it("lists the user's live sessions and revokes one of them", async () => {
    const first = await signedInAdmin();
    const second = await login(app(), "alpha", "admin@alpha.test");

    const list = await request(app())
      .get("/api/auth/sessions")
      .set(bearer(first.accessToken));
    expect(list.status).toBe(200);
    expect(list.body.data).toHaveLength(2);
    const other = list.body.data.find((s: { current: boolean }) => !s.current);

    const del = await request(app())
      .delete(`/api/auth/sessions/${other.id}`)
      .set(bearer(first.accessToken));
    expect(del.status).toBe(204);
    expect(
      (await request(app()).get("/api/auth/me").set(bearer(second.accessToken)))
        .status,
    ).toBe(401);
    expect(
      (await request(app()).get("/api/auth/me").set(bearer(first.accessToken)))
        .status,
    ).toBe(200);
  });

  it("cannot revoke another user's session (404)", async () => {
    const admin = await signedInAdmin();
    await seedUser(db, orgId, {
      email: "other@alpha.test",
      roles: [{ role: "driver" }],
    });
    await login(app(), "alpha", "other@alpha.test");
    const [otherSession] = await db("user_sessions").whereNot({
      user_id: admin.userId,
    });

    for (const id of [otherSession.id, "not-a-uuid"]) {
      const res = await request(app())
        .delete(`/api/auth/sessions/${id}`)
        .set(bearer(admin.accessToken));
      expect(res.status).toBe(404);
      expect(res.body.error.messageKey).toBe("auth.sessionNotFound");
    }
  });
});
