import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import {
  assertSiteAccess,
  canAccessSite,
  canGrant,
  createAuthGuards,
  siteFilter,
  type Actor,
  type Grant,
} from "../../../src/core/authorization/index.js";
import { errorHandler } from "../../../src/core/http/index.js";
import { toGrants } from "../../../src/modules/access/index.js";

function actor(grants: Record<string, Grant>): Actor {
  return {
    userId: "u",
    audience: "tenant",
    orgId: "o",
    sessionId: "s",
    scope: "SITE",
    siteIds: [],
    persona: null,
    permissions: new Set(Object.keys(grants)),
    grants: new Map(Object.entries(grants)),
  };
}

describe("toGrants", () => {
  it("unions sites per permission and lets ORG win, without leaking scope across permissions", () => {
    const grants = toGrants([
      {
        scope: "SITE",
        site_ids: ["a"],
        permissions: ["user.manage", "trip.view"],
      },
      { scope: "SITE", site_ids: ["b"], permissions: ["trip.view"] },
      { scope: "ORG", site_ids: [], permissions: ["trip.operate"] },
    ]);
    expect(grants.get("user.manage")).toEqual({
      scope: "SITE",
      siteIds: ["a"],
    });
    expect(grants.get("trip.view")).toEqual({
      scope: "SITE",
      siteIds: ["a", "b"],
    });
    expect(grants.get("trip.operate")).toEqual({ scope: "ORG", siteIds: [] });
  });
});

describe("site scope helpers", () => {
  const a = actor({
    "user.view": { scope: "SITE", siteIds: ["s1"] },
    "trip.view": { scope: "ORG", siteIds: [] },
  });

  it("checks a site against the permission's own grant", () => {
    expect(canAccessSite(a, "user.view", "s1")).toBe(true);
    expect(canAccessSite(a, "user.view", "s2")).toBe(false);
    expect(canAccessSite(a, "trip.view", "s2")).toBe(true);
    expect(canAccessSite(a, "user.manage", "s1")).toBe(false);
    expect(() => assertSiteAccess(a, "user.view", ["s1", "s2"])).toThrow();
  });

  it("returns a list filter: site ids, or null for the whole org", () => {
    expect(siteFilter(a, "user.view")).toEqual(["s1"]);
    expect(siteFilter(a, "trip.view")).toBeNull();
    expect(() => siteFilter(a, "user.manage")).toThrow();
  });

  it("only lets an actor grant a permission within their own reach", () => {
    expect(canGrant(a, "user.view", { scope: "SITE", siteIds: ["s1"] })).toBe(
      true,
    );
    expect(
      canGrant(a, "user.view", { scope: "SITE", siteIds: ["s1", "s2"] }),
    ).toBe(false);
    expect(canGrant(a, "user.view", { scope: "ORG", siteIds: [] })).toBe(false);
    expect(canGrant(a, "trip.view", { scope: "ORG", siteIds: [] })).toBe(true);
    expect(canGrant(a, "role.manage", { scope: "SITE", siteIds: ["s1"] })).toBe(
      false,
    );
  });
});

describe("createAuthGuards", () => {
  const verifier = {
    verifyAccessToken(token: string) {
      if (token !== "good") throw new Error("bad");
      return { sub: "u", aud: "tenant" as const, sid: "s", tv: 0, org: "o" };
    },
  };
  const resolver = {
    resolve: async () => actor({ "user.view": { scope: "ORG", siteIds: [] } }),
  };
  const guards = createAuthGuards(verifier, resolver);

  function appWith(...handlers: express.RequestHandler[]) {
    const app = express();
    app.get("/x", ...handlers, (_req, res) => {
      res.status(204).send();
    });
    app.use(errorHandler);
    return app;
  }

  it("401 without a valid bearer token", async () => {
    const app = appWith(guards.requireAuth());
    expect((await request(app).get("/x")).status).toBe(401);
    expect(
      (await request(app).get("/x").set("Authorization", "Bearer nope")).status,
    ).toBe(401);
    expect(
      (await request(app).get("/x").set("Authorization", "Bearer good")).status,
    ).toBe(204);
  });

  it("403 for a missing permission or the wrong audience", async () => {
    const auth = { Authorization: "Bearer good" };
    expect(
      (
        await request(appWith(guards.requirePermission("user.view")))
          .get("/x")
          .set(auth)
      ).status,
    ).toBe(204);
    expect(
      (
        await request(appWith(guards.requirePermission("user.manage")))
          .get("/x")
          .set(auth)
      ).status,
    ).toBe(403);
    const platform = await request(
      appWith(guards.requirePermission("platform.org.manage")),
    )
      .get("/x")
      .set(auth);
    expect(platform.body.error.messageKey).toBe("auth.wrongAudience");
  });

  it("refuses to mix platform and tenant codes in one guard", () => {
    expect(() =>
      guards.requirePermission("user.view", "platform.org.manage"),
    ).toThrow();
  });
});
