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
import { cleanDb, closeTestDb, openTestDb } from "../../helpers/db.js";
import {
  bearer,
  login,
  seedOrg,
  seedSite,
  seedUser,
} from "../../helpers/fixtures.js";

let db: Knex;
let orgId: string;
let admin: string;
const app = () => createApp({ db });

beforeAll(async () => {
  db = await openTestDb();
});
beforeEach(async () => {
  orgId = await seedOrg(db, "alpha");
  await seedUser(db, orgId, {
    email: "admin@alpha.test",
    roles: [{ role: "org_admin" }],
  });
  admin = (await login(app(), "alpha", "admin@alpha.test")).accessToken;
});
afterEach(() => cleanDb(db));
afterAll(() => closeTestDb(db));

async function customRole(org: string, name: string, codes: string[]) {
  const [role] = await db("roles")
    .insert({ organization_id: org, name })
    .returning("id");
  await db("role_permissions").insert(
    codes.map((c) => ({ role_id: role.id, permission_code: c })),
  );
  return role.id as string;
}

const createRole = (token: string, body: object) =>
  request(app()).post("/api/roles").set(bearer(token)).send(body);

describe("GET /api/permissions", () => {
  it("lists the tenant permission catalogue", async () => {
    const res = await request(app()).get("/api/permissions").set(bearer(admin));
    expect(res.status).toBe(200);
    expect(res.body.data).toContainEqual({
      code: "user.manage",
      module: "access",
      featureKey: null,
    });
    expect(
      res.body.data.some((p: { code: string }) =>
        p.code.startsWith("platform."),
      ),
    ).toBe(false);
  });

  it("needs role.view", async () => {
    await seedUser(db, orgId, {
      email: "drv@alpha.test",
      roles: [{ role: "driver" }],
    });
    const driver = await login(app(), "alpha", "drv@alpha.test");
    const res = await request(app())
      .get("/api/permissions")
      .set(bearer(driver.accessToken));
    expect(res.status).toBe(403);
    expect(res.body.error.messageKey).toBe("auth.forbidden");
    expect((await request(app()).get("/api/permissions")).status).toBe(401);
  });
});

describe("/api/roles", () => {
  it("lists system roles and the org's own roles, never another org's", async () => {
    const beta = await seedOrg(db, "beta");
    await customRole(beta, "Beta Secret", ["user.view"]);
    await customRole(orgId, "Dispatcher", ["trip.view"]);

    const res = await request(app()).get("/api/roles").set(bearer(admin));

    const names = res.body.data.map((r: { name: string }) => r.name);
    expect(names).toContain("Org Admin");
    expect(names).toContain("Dispatcher");
    expect(names).not.toContain("Beta Secret");
    const orgAdmin = res.body.data.find(
      (r: { systemKey: string }) => r.systemKey === "org_admin",
    );
    expect(orgAdmin).toMatchObject({ isSystem: true, assignedUserCount: 1 });
  });

  it("is 404 for another org's role", async () => {
    const other = await customRole(await seedOrg(db, "beta"), "Beta Role", [
      "user.view",
    ]);
    for (const res of [
      await request(app()).get(`/api/roles/${other}`).set(bearer(admin)),
      await request(app())
        .patch(`/api/roles/${other}`)
        .set(bearer(admin))
        .send({ name: "Mine now" }),
      await request(app()).delete(`/api/roles/${other}`).set(bearer(admin)),
    ]) {
      expect(res.status).toBe(404);
      expect(res.body.error.messageKey).toBe("access.roleNotFound");
    }
  });

  it("creates, renames, re-permissions and deletes a custom role", async () => {
    const created = await createRole(admin, {
      name: "Dispatcher",
      permissionCodes: ["trip.view", "route.view"],
    });
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({
      name: "Dispatcher",
      isSystem: false,
      permissionCodes: ["route.view", "trip.view"],
    });
    const id = created.body.data.id;

    const updated = await request(app())
      .patch(`/api/roles/${id}`)
      .set(bearer(admin))
      .send({ name: "Dispatch", permissionCodes: ["trip.view"] });
    expect(updated.body.data).toMatchObject({
      name: "Dispatch",
      permissionCodes: ["trip.view"],
    });

    expect(
      (await request(app()).delete(`/api/roles/${id}`).set(bearer(admin)))
        .status,
    ).toBe(204);
  });

  it("rejects unknown codes, taken names and edits to system roles", async () => {
    const unknown = await createRole(admin, {
      name: "X",
      permissionCodes: ["platform.org.manage"],
    });
    expect(unknown.status).toBe(400);
    expect(unknown.body.error).toMatchObject({
      messageKey: "access.unknownPermission",
      unknown: ["platform.org.manage"],
    });

    expect(
      (
        await createRole(admin, {
          name: "org admin",
          permissionCodes: ["user.view"],
        })
      ).body.error.messageKey,
    ).toBe("access.roleNameTaken");
    await customRole(orgId, "Dispatcher", ["trip.view"]);
    expect(
      (
        await createRole(admin, {
          name: "DISPATCHER",
          permissionCodes: ["user.view"],
        })
      ).status,
    ).toBe(409);

    const system = await db("roles").where({ system_key: "driver" }).first();
    const edit = await request(app())
      .patch(`/api/roles/${system.id}`)
      .set(bearer(admin))
      .send({ name: "Pilot" });
    expect(edit.status).toBe(403);
    expect(edit.body.error.messageKey).toBe("access.roleSystemReadonly");
  });

  it("blocks privilege escalation: a role can only carry permissions the actor holds", async () => {
    const limited = await customRole(orgId, "Role Admin", [
      "role.view",
      "role.manage",
      "trip.view",
    ]);
    await seedUser(db, orgId, {
      email: "ra@alpha.test",
      roles: [{ role: limited }],
    });
    const actor = await login(app(), "alpha", "ra@alpha.test");

    const res = await createRole(actor.accessToken, {
      name: "Sneaky",
      permissionCodes: ["trip.view", "user.manage"],
    });
    expect(res.status).toBe(403);
    expect(res.body.error).toMatchObject({
      messageKey: "access.privilegeEscalation",
      escalating: ["user.manage"],
    });
    expect(
      (
        await createRole(actor.accessToken, {
          name: "Fine",
          permissionCodes: ["trip.view"],
        })
      ).status,
    ).toBe(201);
  });

  it("needs role.manage organisation-wide to change roles", async () => {
    const site = await seedSite(db, orgId, "MAIN");
    const roleAdmin = await customRole(orgId, "Role Admin", [
      "role.view",
      "role.manage",
      "trip.view",
    ]);
    await seedUser(db, orgId, {
      email: "sra@alpha.test",
      roles: [{ role: roleAdmin, scope: "SITE", siteIds: [site] }],
    });
    const actor = await login(app(), "alpha", "sra@alpha.test");

    const res = await createRole(actor.accessToken, {
      name: "Site Role",
      permissionCodes: ["trip.view"],
    });
    expect(res.status).toBe(403);
    expect(res.body.error.messageKey).toBe("access.scopeOutOfBounds");
  });

  it("refuses to delete a role that is assigned", async () => {
    const id = await customRole(orgId, "Dispatcher", ["trip.view"]);
    await seedUser(db, orgId, { roles: [{ role: id }] });
    const res = await request(app())
      .delete(`/api/roles/${id}`)
      .set(bearer(admin));
    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({
      messageKey: "access.roleInUse",
      assignedUserCount: 1,
    });
  });

  it("clones a system role into an editable custom role", async () => {
    const system = await db("roles")
      .where({ system_key: "transport_manager" })
      .first();
    const res = await request(app())
      .post(`/api/roles/${system.id}/clone`)
      .set(bearer(admin))
      .send({ name: "TM Lite" });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ name: "TM Lite", isSystem: false });
    expect(res.body.data.permissionCodes).toContain("route.manage");
  });

  it("validates bodies with access.invalidRequest", async () => {
    const res = await createRole(admin, { name: "", permissionCodes: [] });
    expect(res.status).toBe(400);
    expect(res.body.error.messageKey).toBe("access.invalidRequest");
  });
});
