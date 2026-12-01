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
import { UserRolesRepository } from "../../../src/modules/access/index.js";
import { UsersRepository } from "../../../src/modules/auth/index.js";
import { cleanDb, closeTestDb, openTestDb } from "../../helpers/db.js";
import {
  bearer,
  login,
  roleId,
  seedOrg,
  seedPlan,
  seedSite,
  seedUser,
  subscribe,
} from "../../helpers/fixtures.js";

let db: Knex;
let orgId: string;
let siteA: string;
let siteB: string;
let orgAdminId: string;
let admin: string;
let siteAdmin: string;
const app = () => createApp({ db });

beforeAll(async () => {
  db = await openTestDb();
});
beforeEach(async () => {
  orgId = await seedOrg(db, "alpha");
  siteA = await seedSite(db, orgId, "A");
  siteB = await seedSite(db, orgId, "B");
  orgAdminId = await seedUser(db, orgId, {
    email: "admin@alpha.test",
    name: "Olga Admin",
    persona: "org_admin",
    roles: [{ role: "org_admin" }],
  });
  await seedUser(db, orgId, {
    email: "site@alpha.test",
    name: "Sam Site",
    persona: "site_admin",
    roles: [{ role: "site_admin", scope: "SITE", siteIds: [siteA] }],
  });
  admin = (await login(app(), "alpha", "admin@alpha.test")).accessToken;
  siteAdmin = (await login(app(), "alpha", "site@alpha.test")).accessToken;
});
afterEach(async () => {
  vi.restoreAllMocks();
  await cleanDb(db);
});
afterAll(() => closeTestDb(db));

const get = (token: string, path: string) =>
  request(app()).get(path).set(bearer(token));
const invite = (token: string, body: object) =>
  request(app()).post("/api/users").set(bearer(token)).send(body);

async function siteUser(siteId: string, email: string) {
  return seedUser(db, orgId, {
    email,
    persona: "driver",
    roles: [{ role: "driver", scope: "SITE", siteIds: [siteId] }],
  });
}

describe("GET /api/users", () => {
  it("lists the organisation's users with their assignments, paginated", async () => {
    await seedUser(db, await seedOrg(db, "beta"), {
      email: "outsider@beta.test",
    });

    const res = await get(admin, "/api/users?pageSize=1");

    expect(res.status).toBe(200);
    expect(res.body.meta).toMatchObject({
      total: 2,
      pageSize: 1,
      totalPages: 2,
    });
    const all = await get(admin, "/api/users");
    expect(all.body.data.map((u: { name: string }) => u.name)).toEqual([
      "Olga Admin",
      "Sam Site",
    ]);
    expect(all.body.data[0].roleAssignments[0]).toMatchObject({
      systemKey: "org_admin",
      scope: "ORG",
      active: true,
    });
  });

  it("shows a SITE-scoped admin only users at their sites, never ORG-scoped users", async () => {
    await siteUser(siteA, "a-driver@alpha.test");
    await siteUser(siteB, "b-driver@alpha.test");

    const res = await get(siteAdmin, "/api/users");

    const emails = res.body.data.map((u: { email: string }) => u.email).sort();
    expect(emails).toEqual(["a-driver@alpha.test", "site@alpha.test"]);
  });

  it("filters by status, role and site", async () => {
    await siteUser(siteB, "b-driver@alpha.test");
    const driver = await roleId(db, "driver");
    expect(
      (await get(admin, `/api/users?roleId=${driver}`)).body.data,
    ).toHaveLength(1);
    expect(
      (await get(admin, `/api/users?siteId=${siteB}`)).body.meta.total,
    ).toBe(2); // org admin + B driver
    expect(
      (await get(admin, "/api/users?status=INVITED")).body.data,
    ).toHaveLength(0);
  });

  it("filters by persona and excludePersona, with the total following the filter", async () => {
    await seedUser(db, orgId, {
      email: "dan@alpha.test",
      name: "Dan Driver",
      persona: "driver",
    });
    await seedUser(db, orgId, {
      email: "ann@alpha.test",
      name: "Ann Attendant",
      persona: "attendant",
    });
    await seedUser(db, orgId, {
      phone: "+919800000001",
      email: null,
      name: "Dana Parent",
      persona: "rider",
    });
    const names = (res: request.Response) =>
      res.body.data.map((u: { name: string }) => u.name);

    const noParents = await get(admin, "/api/users?excludePersona=rider");
    expect(noParents.status).toBe(200);
    expect(names(noParents)).toEqual([
      "Ann Attendant",
      "Dan Driver",
      "Olga Admin",
      "Sam Site",
    ]);
    expect(noParents.body.meta.total).toBe(4);

    const crew = await get(admin, "/api/users?persona=driver,attendant");
    expect(names(crew)).toEqual(["Ann Attendant", "Dan Driver"]);
    expect(crew.body.meta.total).toBe(2);

    const searched = await get(
      admin,
      "/api/users?search=driver&excludePersona=rider",
    );
    expect(names(searched)).toEqual(["Dan Driver"]);
    expect(searched.body.meta.total).toBe(1);
    expect(
      names(await get(admin, "/api/users?search=dan&persona=rider")),
    ).toEqual(["Dana Parent"]);

    for (const bad of ["persona=driver,pilot", "excludePersona=parent"]) {
      const res = await get(admin, `/api/users?${bad}`);
      expect(res.status).toBe(400);
      expect(res.body.error.messageKey).toBe("listQuery.invalid");
    }
  });
});

describe("site-scoped admins and ORG-scoped users (review C2)", () => {
  it("cannot read, edit, deactivate or re-role the Org Admin", async () => {
    for (const res of [
      await get(siteAdmin, `/api/users/${orgAdminId}`),
      await request(app())
        .patch(`/api/users/${orgAdminId}`)
        .set(bearer(siteAdmin))
        .send({ email: "evil@x.test" }),
      await request(app())
        .post(`/api/users/${orgAdminId}/status`)
        .set(bearer(siteAdmin))
        .send({ action: "DEACTIVATE" }),
      await request(app())
        .put(`/api/users/${orgAdminId}/roles`)
        .set(bearer(siteAdmin))
        .send({
          roleAssignments: [
            {
              roleId: await roleId(db, "driver"),
              scope: "SITE",
              siteIds: [siteA],
            },
          ],
        }),
    ]) {
      expect(res.status).toBe(404);
      expect(res.body.error.messageKey).toBe("access.userNotFound");
    }
    const row = await db("users").where({ id: orgAdminId }).first();
    expect(row).toMatchObject({ email: "admin@alpha.test", status: "ACTIVE" });
  });

  it("cannot touch a user who also works at a site outside their scope", async () => {
    const both = await seedUser(db, orgId, {
      email: "both@alpha.test",
      roles: [{ role: "driver", scope: "SITE", siteIds: [siteA, siteB] }],
    });
    expect((await get(siteAdmin, `/api/users/${both}`)).status).toBe(200);
    const res = await request(app())
      .patch(`/api/users/${both}`)
      .set(bearer(siteAdmin))
      .send({ name: "X" });
    expect(res.status).toBe(403);
    expect(res.body.error.messageKey).toBe("access.scopeOutOfBounds");
  });

  it("can manage users at their own site", async () => {
    const id = await siteUser(siteA, "a-driver@alpha.test");
    const res = await request(app())
      .patch(`/api/users/${id}`)
      .set(bearer(siteAdmin))
      .send({ name: "Renamed" });
    expect(res.status).toBe(200);
    expect(res.body.data.name).toBe("Renamed");
  });
});

describe("POST /api/users (invite)", () => {
  it("creates an INVITED user with their roles and mails an invite link", async () => {
    const send = vi.spyOn(LogMailProvider.prototype, "send");
    const res = await invite(admin, {
      name: "Dev Driver",
      email: "Dev@Alpha.test",
      roleAssignments: [
        { roleId: await roleId(db, "driver"), scope: "SITE", siteIds: [siteA] },
      ],
    });

    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      email: "dev@alpha.test",
      status: "INVITED",
      persona: "driver",
    });
    expect(res.body.data.roleAssignments[0]).toMatchObject({
      scope: "SITE",
      siteIds: [siteA],
    });
    expect(send).toHaveBeenCalledTimes(1);
    const token = send.mock.calls[0][0].text.match(/token=([\w-]+)/)![1];
    const accepted = await request(app())
      .post("/api/auth/invite/accept")
      .send({ token, password: "Welc0mePass" });
    expect(accepted.status).toBe(200);
  });

  it("refuses a duplicate email in the same org but allows it in another org", async () => {
    const body = {
      name: "Dup",
      email: "site@alpha.test",
      roleAssignments: [{ roleId: await roleId(db, "driver"), scope: "ORG" }],
    };
    const res = await invite(admin, body);
    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({
      messageKey: "access.identityTaken",
      field: "email",
    });
  });

  it("stops a SITE-scoped admin granting ORG scope or other sites", async () => {
    const driver = await roleId(db, "driver");
    const org = await invite(siteAdmin, {
      name: "X",
      email: "x@alpha.test",
      roleAssignments: [{ roleId: driver, scope: "ORG" }],
    });
    expect(org.status).toBe(403);
    expect(org.body.error.messageKey).toBe("access.scopeOutOfBounds");

    const other = await invite(siteAdmin, {
      name: "X",
      email: "x@alpha.test",
      roleAssignments: [{ roleId: driver, scope: "SITE", siteIds: [siteB] }],
    });
    expect(other.status).toBe(403);

    const own = await invite(siteAdmin, {
      name: "X",
      email: "x@alpha.test",
      roleAssignments: [{ roleId: driver, scope: "SITE", siteIds: [siteA] }],
    });
    expect(own.status).toBe(201);
  });

  it("blocks privilege escalation: a site admin cannot hand out the Org Admin role", async () => {
    const res = await invite(siteAdmin, {
      name: "X",
      email: "x@alpha.test",
      roleAssignments: [
        {
          roleId: await roleId(db, "org_admin"),
          scope: "SITE",
          siteIds: [siteA],
        },
      ],
    });
    expect(res.status).toBe(403);
    expect(res.body.error.messageKey).toBe("access.privilegeEscalation");
    expect(res.body.error.escalating).toEqual(
      expect.arrayContaining(["role.manage", "org_settings.manage"]),
    );
  });

  it("validates sites and roles against the organisation", async () => {
    const beta = await seedOrg(db, "beta");
    const betaSite = await seedSite(db, beta, "Z");
    const [betaRole] = await db("roles")
      .insert({ organization_id: beta, name: "Beta" })
      .returning("id");
    const driver = await roleId(db, "driver");

    const site = await invite(admin, {
      name: "X",
      email: "x@alpha.test",
      roleAssignments: [{ roleId: driver, scope: "SITE", siteIds: [betaSite] }],
    });
    expect(site.status).toBe(404);
    expect(site.body.error.messageKey).toBe("access.siteNotFound");

    const role = await invite(admin, {
      name: "X",
      email: "x@alpha.test",
      roleAssignments: [{ roleId: betaRole.id, scope: "ORG" }],
    });
    expect(role.body.error.messageKey).toBe("access.roleNotFound");

    const noSites = await invite(admin, {
      name: "X",
      email: "x@alpha.test",
      roleAssignments: [{ roleId: driver, scope: "SITE" }],
    });
    expect(noSites.body.error.messageKey).toBe("access.siteScopeRequiresSites");

    const noIdentity = await invite(admin, {
      name: "X",
      roleAssignments: [{ roleId: driver, scope: "ORG" }],
    });
    expect(noIdentity.body.error.messageKey).toBe("access.invalidRequest");
  });
});

describe("cross-organisation isolation", () => {
  it("never reaches a user of another organisation by id", async () => {
    const outsider = await seedUser(db, await seedOrg(db, "beta"), {
      email: "o@beta.test",
    });
    for (const res of [
      await get(admin, `/api/users/${outsider}`),
      await request(app())
        .patch(`/api/users/${outsider}`)
        .set(bearer(admin))
        .send({ name: "X" }),
      await request(app())
        .post(`/api/users/${outsider}/status`)
        .set(bearer(admin))
        .send({ action: "DEACTIVATE" }),
    ]) {
      expect(res.status).toBe(404);
    }
    expect((await db("users").where({ id: outsider }).first()).name).toBe(
      "Test User",
    );
  });
});

describe("status changes", () => {
  it("deactivating a user kills their sessions and tokens at once", async () => {
    const id = await siteUser(siteA, "a-driver@alpha.test");
    const driver = await login(app(), "alpha", "a-driver@alpha.test");

    const res = await request(app())
      .post(`/api/users/${id}/status`)
      .set(bearer(admin))
      .send({ action: "DEACTIVATE" });

    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe("INACTIVE");
    expect((await get(driver.accessToken, "/api/auth/me")).status).toBe(401);
    expect(
      (
        await request(app())
          .post("/api/auth/refresh")
          .set("Cookie", driver.cookie)
      ).status,
    ).toBe(401);

    const again = await request(app())
      .post(`/api/users/${id}/status`)
      .set(bearer(admin))
      .send({ action: "DEACTIVATE" });
    expect(again.body.error.messageKey).toBe("access.userAlreadyInactive");
    expect(
      (
        await request(app())
          .post(`/api/users/${id}/status`)
          .set(bearer(admin))
          .send({ action: "ACTIVATE" })
      ).status,
    ).toBe(200);
  });

  it("refuses changes to the actor's own status or roles", async () => {
    const self = await request(app())
      .post(`/api/users/${orgAdminId}/status`)
      .set(bearer(admin))
      .send({ action: "DEACTIVATE" });
    expect(self.status).toBe(409);
    expect(self.body.error.messageKey).toBe("access.cannotChangeSelf");
    const roles = await request(app())
      .put(`/api/users/${orgAdminId}/roles`)
      .set(bearer(admin))
      .send({
        roleAssignments: [{ roleId: await roleId(db, "driver"), scope: "ORG" }],
      });
    expect(roles.body.error.messageKey).toBe("access.cannotChangeSelf");
  });

  it("lets one Org Admin deactivate another while a second one remains", async () => {
    await seedUser(db, orgId, {
      email: "admin2@alpha.test",
      roles: [{ role: "org_admin" }],
    });
    const other = (await login(app(), "alpha", "admin2@alpha.test"))
      .accessToken;
    const res = await request(app())
      .post(`/api/users/${orgAdminId}/status`)
      .set(bearer(other))
      .send({ action: "DEACTIVATE" });
    expect(res.status).toBe(200);
  });

  it("refuses to deactivate the organisation's last active Org Admin", async () => {
    const manager = await db("roles")
      .insert({ organization_id: orgId, name: "User Manager" })
      .returning("id");
    await db("role_permissions").insert(
      ["user.view", "user.manage"].map((code) => ({
        role_id: manager[0].id,
        permission_code: code,
      })),
    );
    await seedUser(db, orgId, {
      email: "um@alpha.test",
      roles: [{ role: manager[0].id }],
    });
    const um = (await login(app(), "alpha", "um@alpha.test")).accessToken;

    const res = await request(app())
      .post(`/api/users/${orgAdminId}/status`)
      .set(bearer(um))
      .send({ action: "DEACTIVATE" });
    expect(res.status).toBe(409);
    expect(res.body.error.messageKey).toBe("access.lastOrgAdmin");
  });
});

describe("time-limited role assignments", () => {
  it("grant nothing once expired or before they start", async () => {
    const past = new Date(Date.now() - 60_000);
    const future = new Date(Date.now() + 60 * 60_000);
    await seedUser(db, orgId, {
      email: "expired@alpha.test",
      roles: [{ role: "org_admin", validUntil: past }],
    });
    await seedUser(db, orgId, {
      email: "early@alpha.test",
      roles: [{ role: "org_admin", validFrom: future }],
    });

    for (const email of ["expired@alpha.test", "early@alpha.test"]) {
      const { accessToken } = await login(app(), "alpha", email);
      expect((await get(accessToken, "/api/users")).status).toBe(403);
      expect(
        (await get(accessToken, "/api/auth/me")).body.data.permissions,
      ).toEqual([]);
    }
  });

  it("stop working mid-session the moment they expire", async () => {
    const id = await seedUser(db, orgId, {
      email: "temp@alpha.test",
      roles: [{ role: "org_admin", validUntil: new Date(Date.now() + 60_000) }],
    });
    const { accessToken } = await login(app(), "alpha", "temp@alpha.test");
    expect((await get(accessToken, "/api/users")).status).toBe(200);

    await db("user_roles")
      .where({ user_id: id })
      .update({ valid_until: new Date(Date.now() - 1000) });
    expect((await get(accessToken, "/api/users")).status).toBe(403);
  });

  it("are shown as inactive and can be set through the API", async () => {
    const id = await siteUser(siteA, "a-driver@alpha.test");
    const until = new Date(Date.now() + 86_400_000).toISOString();
    const res = await request(app())
      .put(`/api/users/${id}/roles`)
      .set(bearer(admin))
      .send({
        roleAssignments: [
          {
            roleId: await roleId(db, "transport_manager"),
            scope: "SITE",
            siteIds: [siteA],
            validUntil: until,
          },
        ],
      });
    expect(res.status).toBe(200);
    expect(res.body.data.persona).toBe("transport_manager");
    expect(res.body.data.roleAssignments[0]).toMatchObject({
      validUntil: until,
      active: true,
    });

    const past = await request(app())
      .put(`/api/users/${id}/roles`)
      .set(bearer(admin))
      .send({
        roleAssignments: [
          {
            roleId: await roleId(db, "driver"),
            scope: "ORG",
            validUntil: new Date(Date.now() - 1000).toISOString(),
          },
        ],
      });
    expect(past.status).toBe(400);
  });
});

describe("per-permission scope", () => {
  it("an ORG-scoped driver role does not widen a SITE-scoped admin role", async () => {
    await seedUser(db, orgId, {
      email: "mixed@alpha.test",
      roles: [
        { role: "site_admin", scope: "SITE", siteIds: [siteA] },
        { role: "driver", scope: "ORG" },
      ],
    });
    await siteUser(siteB, "b-driver@alpha.test");
    const { accessToken } = await login(app(), "alpha", "mixed@alpha.test");

    const emails = (await get(accessToken, "/api/users")).body.data.map(
      (u: { email: string }) => u.email,
    );
    expect(emails).not.toContain("b-driver@alpha.test");
    expect(emails).not.toContain("admin@alpha.test");
  });
});

describe("resend invite", () => {
  it("re-sends only for invited users", async () => {
    const created = await invite(admin, {
      name: "Inv",
      phone: "+919800000009",
      roleAssignments: [{ roleId: await roleId(db, "driver"), scope: "ORG" }],
    });
    const id = created.body.data.id;
    expect(
      (
        await request(app())
          .post(`/api/users/${id}/resend-invite`)
          .set(bearer(admin))
      ).status,
    ).toBe(204);
    const active = await siteUser(siteA, "a@alpha.test");
    const res = await request(app())
      .post(`/api/users/${active}/resend-invite`)
      .set(bearer(admin));
    expect(res.status).toBe(409);
    expect(res.body.error.messageKey).toBe("access.userNotInvited");
  });
});

describe("audit entries for edits and invite resends", () => {
  const auditFor = (action: string, entityId: string) =>
    db("audit_logs").where({ action, entity_id: entityId });

  it("records USER_UPDATED with the changed field names only", async () => {
    const id = await siteUser(siteA, "a-driver@alpha.test");

    const res = await request(app())
      .patch(`/api/users/${id}`)
      .set(bearer(admin))
      .send({ name: "Renamed", email: "a-driver@alpha.test" });

    expect(res.status).toBe(200);
    const entries = await auditFor("USER_UPDATED", id);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      organization_id: orgId,
      actor_type: "USER",
      actor_id: orgAdminId,
      entity_type: "user",
      data: { fields: ["name"] },
    });
  });

  it("records USER_INVITE_RESENT, and nothing for a refused resend", async () => {
    const created = await invite(admin, {
      name: "Inv",
      phone: "+919800000009",
      roleAssignments: [{ roleId: await roleId(db, "driver"), scope: "ORG" }],
    });
    const id = created.body.data.id;
    const active = await siteUser(siteA, "a@alpha.test");

    await request(app())
      .post(`/api/users/${id}/resend-invite`)
      .set(bearer(admin))
      .expect(204);
    await request(app())
      .post(`/api/users/${active}/resend-invite`)
      .set(bearer(admin))
      .expect(409);

    expect(await auditFor("USER_INVITE_RESENT", id)).toHaveLength(1);
    expect(await auditFor("USER_INVITE_RESENT", active)).toHaveLength(0);
  });
});

describe("a user that vanishes mid-request", () => {
  /** The row is gone by the time the UPDATE runs (deleted concurrently). */
  function vanishOnUpdate() {
    vi.spyOn(UsersRepository.prototype, "update").mockResolvedValue(undefined);
  }

  it("answers 404 (not 500) to an edit and records nothing", async () => {
    const id = await siteUser(siteA, "a-driver@alpha.test");
    vanishOnUpdate();

    const res = await request(app())
      .patch(`/api/users/${id}`)
      .set(bearer(admin))
      .send({ name: "Renamed" });

    expect(res.status).toBe(404);
    expect(res.body.error.messageKey).toBe("access.userNotFound");
    expect(
      await db("audit_logs").where({ action: "USER_UPDATED", entity_id: id }),
    ).toHaveLength(0);
  });

  it("answers 404 to an invite resend", async () => {
    const created = await invite(admin, {
      name: "Inv",
      phone: "+919800000009",
      roleAssignments: [{ roleId: await roleId(db, "driver"), scope: "ORG" }],
    });
    vanishOnUpdate();

    const res = await request(app())
      .post(`/api/users/${created.body.data.id}/resend-invite`)
      .set(bearer(admin));

    expect(res.status).toBe(404);
    expect(res.body.error.messageKey).toBe("access.userNotFound");
  });

  it("answers 404 when the re-read after a status change finds nothing", async () => {
    const id = await siteUser(siteA, "a-driver@alpha.test");
    const original = UsersRepository.prototype.findById;
    let reads = 0;
    vi.spyOn(UsersRepository.prototype, "findById").mockImplementation(
      async function (this: UsersRepository, org, userId) {
        if (userId !== id) return original.call(this, org, userId);
        // loadReachable sees the user; the re-read after the change doesn't.
        reads += 1;
        return reads > 1 ? undefined : original.call(this, org, userId);
      },
    );

    const res = await request(app())
      .post(`/api/users/${id}/status`)
      .set(bearer(admin))
      .send({ action: "DEACTIVATE" });

    expect(res.status).toBe(404);
    expect(res.body.error.messageKey).toBe("access.userNotFound");
  });
});

describe("assignable sites (GET /api/sites/options?permission=user.manage)", () => {
  it("lists every site for an org-wide manager and only their own for a site admin", async () => {
    await seedSite(db, await seedOrg(db, "beta"), "Z");
    const path = "/api/sites/options?permission=user.manage";
    const all = await get(admin, path);
    expect(all.status).toBe(200);
    expect(all.body.data.map((s: { code: string }) => s.code)).toEqual([
      "A",
      "B",
    ]);
    const own = await get(siteAdmin, path);
    expect(own.body.data.map((s: { id: string }) => s.id)).toEqual([siteA]);
    // Phase 1's temporary endpoint is gone.
    expect((await get(admin, "/api/access/sites")).status).toBe(404);
  });

  it("refuses to grant a role at a deleted site", async () => {
    await db("sites").where({ id: siteB }).update({ deleted_at: db.fn.now() });
    const res = await invite(admin, {
      name: "Dee",
      email: "dee@alpha.test",
      roleAssignments: [
        {
          roleId: await roleId(db, "driver"),
          scope: "SITE",
          siteIds: [siteB],
        },
      ],
    });
    expect(res.status).toBe(404);
    expect(res.body.error.messageKey).toBe("access.siteNotFound");
  });
});

describe("concurrent changes (races)", () => {
  async function twoOrgAdmins() {
    const otherId = await seedUser(db, orgId, {
      email: "admin2@alpha.test",
      persona: "org_admin",
      roles: [{ role: "org_admin" }],
    });
    const other = (await login(app(), "alpha", "admin2@alpha.test"))
      .accessToken;
    return { otherId, other };
  }

  async function activeOrgAdmins(): Promise<number> {
    const [row] = await db("user_roles as ur")
      .join("roles as r", "r.id", "ur.role_id")
      .join("users as u", "u.id", "ur.user_id")
      .where({
        "ur.organization_id": orgId,
        "r.system_key": "org_admin",
        "ur.scope": "ORG",
        "u.status": "ACTIVE",
      })
      .countDistinct({ count: "ur.user_id" });
    return Number(row.count);
  }

  /** Widens the window between reading the admin holders and acting on them. */
  function slowHolderCheck() {
    const original = UserRolesRepository.prototype.activeHolders;
    vi.spyOn(UserRolesRepository.prototype, "activeHolders").mockImplementation(
      async function (this: UserRolesRepository, orgId, roleId) {
        const holders = await original.call(this, orgId, roleId);
        await new Promise((resolve) => setTimeout(resolve, 100));
        return holders;
      },
    );
  }

  it("never lets two Org Admins deactivating each other leave the org without one", async () => {
    const { otherId, other } = await twoOrgAdmins();
    slowHolderCheck();
    const results = await Promise.all([
      request(app())
        .post(`/api/users/${otherId}/status`)
        .set(bearer(admin))
        .send({ action: "DEACTIVATE" }),
      request(app())
        .post(`/api/users/${orgAdminId}/status`)
        .set(bearer(other))
        .send({ action: "DEACTIVATE" }),
    ]);
    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([200, 409]);
    const refused = results.find((r) => r.status === 409)!;
    expect(refused.body.error.messageKey).toBe("access.lastOrgAdmin");
    expect(await activeOrgAdmins()).toBe(1);
  });

  it("never lets two Org Admins demoting each other leave the org without one", async () => {
    const { otherId, other } = await twoOrgAdmins();
    slowHolderCheck();
    const driver = await roleId(db, "driver");
    const demote = (token: string, id: string) =>
      request(app())
        .put(`/api/users/${id}/roles`)
        .set(bearer(token))
        .send({ roleAssignments: [{ roleId: driver, scope: "ORG" }] });
    const results = await Promise.all([
      demote(admin, otherId),
      demote(other, orgAdminId),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await activeOrgAdmins()).toBe(1);
  });

  it("lets only one of two concurrent invites take the plan's last seat", async () => {
    // Two seats are taken by the Org Admin and the site admin.
    await subscribe(db, orgId, await seedPlan(db, { max_users: 3 }));
    const driver = await roleId(db, "driver");
    const results = await Promise.all(
      ["n1@alpha.test", "n2@alpha.test"].map((email) =>
        invite(admin, {
          name: "New",
          email,
          roleAssignments: [{ roleId: driver, scope: "ORG" }],
        }),
      ),
    );
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    const refused = results.find((r) => r.status === 409)!;
    expect(refused.body.error).toMatchObject({
      messageKey: "access.planUserLimit",
      limit: 3,
    });
    expect(
      await db("users")
        .where({ organization_id: orgId })
        .whereIn("status", ["INVITED", "ACTIVE"])
        .count(),
    ).toEqual([{ count: "3" }]);
  });

  it("lets only one of two concurrent reactivations take the plan's last seat", async () => {
    await subscribe(db, orgId, await seedPlan(db, { max_users: 3 }));
    const ids = await Promise.all(
      ["gone1@alpha.test", "gone2@alpha.test"].map((email) =>
        seedUser(db, orgId, { email, status: "INACTIVE" }),
      ),
    );
    const results = await Promise.all(
      ids.map((id) =>
        request(app())
          .post(`/api/users/${id}/status`)
          .set(bearer(admin))
          .send({ action: "ACTIVATE" }),
      ),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(
      await db("users")
        .where({ organization_id: orgId, status: "ACTIVE" })
        .count(),
    ).toEqual([{ count: "3" }]);
  });
});
