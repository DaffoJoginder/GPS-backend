import { randomUUID } from "node:crypto";
import type { Knex } from "knex";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../../src/app.js";
import { sanitizeAuditData } from "../../../src/core/audit/index.js";
import {
  PLATFORM_ROLE_PERMISSIONS,
  PLATFORM_ROLES,
} from "../../../src/core/authorization/index.js";
import * as auditPermissionMigration from "../../../src/core/db/migrations/055_platform_audit_permission.js";
import { cleanDb, closeTestDb, openTestDb } from "../../helpers/db.js";
import {
  bearer,
  login,
  PASSWORD,
  platformLogin,
  roleId,
  seedDevice,
  seedOrg,
  seedPlatformUser,
  seedSite,
  seedUser,
  seedVehicle,
} from "../../helpers/fixtures.js";

let db: Knex;
let orgId: string;
let siteA: string;
let staffId: string;
const tokens: Record<string, string> = {};
const app = () => createApp({ db });
const get = (who: string, path: string) =>
  request(app()).get(path).set(bearer(tokens[who]));
const send = (
  method: "post" | "put",
  who: string,
  path: string,
  body: object = {},
) => request(app())[method](path).set(bearer(tokens[who])).send(body);
const actions = async (org: string | null = orgId) =>
  (await db("audit_logs")
    .where(org ? { organization_id: org } : {})
    .orderBy([{ column: "created_at" }, { column: "id" }])
    .pluck("action")) as string[];

beforeAll(async () => {
  db = await openTestDb();
});
afterAll(async () => {
  await cleanDb(db);
  await closeTestDb(db);
});

beforeEach(async () => {
  await cleanDb(db);
  orgId = await seedOrg(db, "alpha");
  siteA = await seedSite(db, orgId, "A");
  await seedUser(db, orgId, {
    email: "admin@a.test",
    name: "Ada Admin",
    roles: [{ role: "org_admin" }],
  });
  await seedUser(db, orgId, {
    email: "siteadmin@a.test",
    roles: [{ role: "site_admin", scope: "SITE", siteIds: [siteA] }],
  });
  staffId = await seedUser(db, orgId, {
    email: "staff@a.test",
    roles: [{ role: "driver" }],
  });
  const beta = await seedOrg(db, "beta");
  await seedUser(db, beta, {
    email: "admin@b.test",
    roles: [{ role: "org_admin" }],
  });
  await seedPlatformUser(db, "sa@bustrack.test", { name: "Sam Staff" });
  tokens.admin = (await login(app(), "alpha", "admin@a.test")).accessToken;
  tokens.siteadmin = (
    await login(app(), "alpha", "siteadmin@a.test")
  ).accessToken;
  tokens.beta = (await login(app(), "beta", "admin@b.test")).accessToken;
  tokens.sa = (await platformLogin(app(), "sa@bustrack.test")).accessToken;
});

describe("audit trail", () => {
  it("records sign-ins with the client IP, and failures for real accounts only", async () => {
    await request(app())
      .post("/api/auth/login")
      .set("User-Agent", "audit-test")
      .send({
        orgSlug: "alpha",
        identifier: "admin@a.test",
        password: "wrong-Passw0rd",
      });
    await request(app()).post("/api/auth/login").send({
      orgSlug: "alpha",
      identifier: "nobody@a.test",
      password: PASSWORD,
    });
    const rows = await db("audit_logs")
      .where({ organization_id: orgId })
      .orderBy("created_at");
    expect(rows.map((r) => r.action)).toEqual([
      "AUTH_LOGIN",
      "AUTH_LOGIN",
      "AUTH_LOGIN_FAILED",
    ]);
    expect(rows[2].ip).toBeTruthy();
    expect(rows[2].user_agent).toBe("audit-test");
    expect(JSON.stringify(rows)).not.toContain("wrong-Passw0rd");
    expect(await actions(null)).toContain("AUTH_LOGIN"); // platform sign-in (no org)
  });

  it("records role, user and alert changes made through the API", async () => {
    const role = await send("post", "admin", "/api/roles", {
      name: "Auditors",
      permissionCodes: ["audit.view"],
    });
    expect(role.status).toBe(201);
    const roles = await send("put", "admin", `/api/users/${staffId}/roles`, {
      roleAssignments: [
        { roleId: await roleId(db, "driver"), scope: "ORG" },
        { roleId: role.body.data.id, scope: "ORG" },
      ],
    });
    expect(roles.status).toBe(200);
    await send("post", "admin", `/api/users/${staffId}/status`, {
      action: "DEACTIVATE",
    });
    const vehicle = await seedVehicle(db, orgId, "KA01A0001", {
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
        dedupe_key: randomUUID(),
        triggered_at: new Date(),
        last_occurred_at: new Date(),
      })
      .returning("id");
    await send("post", "admin", `/api/alerts/${alert.id}/acknowledge`, {});
    expect((await actions()).slice(2)).toEqual([
      "ROLE_CREATED",
      "USER_ROLES_CHANGED",
      "USER_DEACTIVATED",
      "ALERT_ACKNOWLEDGED",
    ]);
    const changed = await db("audit_logs")
      .where({ action: "USER_ROLES_CHANGED" })
      .first();
    expect(changed.entity_id).toBe(staffId);
    expect(changed.data.assignments).toHaveLength(2);
  });

  it("records platform actions on an organisation", async () => {
    const device = await seedDevice(db, "356938035640001");
    await send("post", "sa", "/api/platform/devices/allocate", {
      organizationId: orgId,
      deviceIds: [device],
    });
    await send("post", "sa", `/api/platform/organizations/${orgId}/status`, {
      action: "SUSPEND",
      reason: "unpaid",
    });
    const rows = await db("audit_logs")
      .where({ organization_id: orgId, actor_type: "PLATFORM_USER" })
      .orderBy("created_at");
    expect(rows.map((r) => r.action)).toEqual([
      "DEVICE_ALLOCATED",
      "ORG_STATUS_CHANGED",
    ]);
    expect(rows[1].data).toMatchObject({
      action: "SUSPEND",
      from: "ACTIVE",
      to: "SUSPENDED",
    });
  });

  it("lists entries for org-wide audit.view holders, platform staff unnamed", async () => {
    const device = await seedDevice(db, "356938035640002");
    await send("post", "sa", "/api/platform/devices/allocate", {
      organizationId: orgId,
      deviceIds: [device],
    });
    const res = await get("admin", "/api/audit-logs?pageSize=50");
    expect(res.status).toBe(200);
    expect(
      res.body.data.every(
        (e: { organizationId: string }) => e.organizationId === orgId,
      ),
    ).toBe(true);
    const platform = res.body.data.find(
      (e: { action: string }) => e.action === "DEVICE_ALLOCATED",
    );
    expect(platform.actor).toEqual({
      type: "PLATFORM_USER",
      id: expect.any(String),
      name: null,
    });
    const login = res.body.data.find(
      (e: { action: string; actor: { name: string } }) =>
        e.action === "AUTH_LOGIN" && e.actor.name === "Ada Admin",
    );
    expect(login).toBeTruthy();
    const filtered = await get(
      "admin",
      "/api/audit-logs?action=DEVICE_ALLOCATED",
    );
    expect(filtered.body.meta.total).toBe(1);
    expect((await get("admin", "/api/audit-logs?action=NOPE")).status).toBe(
      400,
    );
    const site = await get("siteadmin", "/api/audit-logs");
    expect(site.status).toBe(403);
    expect(site.body.error.messageKey).toBe("access.scopeOutOfBounds");
    expect((await get("sa", "/api/audit-logs")).status).toBe(403);
  });

  it("lets platform staff read across organisations", async () => {
    const all = await get(
      "sa",
      `/api/platform/audit-logs?organizationId=${orgId}&action=AUTH_LOGIN`,
    );
    expect(all.status).toBe(200);
    expect(all.body.meta.total).toBe(2);
    expect(all.body.data[0].organizationName).toBe("Org alpha");
    expect((await get("admin", "/api/platform/audit-logs")).status).toBe(403);
  });

  it("is Super Admin only: SA reads it, PS, FINANCE and OPS get 403", async () => {
    for (const role of PLATFORM_ROLES) {
      await seedPlatformUser(db, `role-${role.toLowerCase()}@bustrack.test`, {
        role,
        permissions: [...PLATFORM_ROLE_PERMISSIONS[role]],
      });
      const token = (
        await platformLogin(app(), `role-${role.toLowerCase()}@bustrack.test`)
      ).accessToken;
      const res = await request(app())
        .get("/api/platform/audit-logs")
        .set(bearer(token));
      expect([role, res.status]).toEqual([role, role === "SA" ? 200 : 403]);
    }
    expect(PLATFORM_ROLE_PERMISSIONS.SA).toContain("platform.audit.view");
  });

  it("migration 055 grants platform.audit.view to existing SAs only, and down removes it", async () => {
    const sa = await seedPlatformUser(db, "old-sa@bustrack.test", {
      role: "SA",
      permissions: ["platform.org.manage"],
    });
    const ps = await seedPlatformUser(db, "old-ps@bustrack.test", {
      role: "PS",
      permissions: ["platform.org.manage"],
    });
    const perms = async (id: string) =>
      (await db("platform_users").where({ id }).first()).permissions;
    await auditPermissionMigration.up(db);
    await auditPermissionMigration.up(db); // idempotent
    expect(await perms(sa)).toEqual([
      "platform.org.manage",
      "platform.audit.view",
    ]);
    expect(await perms(ps)).toEqual(["platform.org.manage"]);
    await auditPermissionMigration.down(db);
    expect(await perms(sa)).toEqual(["platform.org.manage"]);
  });

  it("is append-only", async () => {
    await expect(
      db("audit_logs").update({ action: "AUTH_LOGOUT" }),
    ).rejects.toThrow(/append-only/);
  });

  it("strips secret-looking fields", () => {
    expect(
      sanitizeAuditData({
        name: "x",
        password: "p",
        nested: { refreshToken: "t", ok: 1 },
      }),
    ).toEqual({ name: "x", nested: { ok: 1 } });
  });
});
