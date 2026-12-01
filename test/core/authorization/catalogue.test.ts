import type { Knex } from "knex";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  PERMISSION_FEATURE_KEYS,
  PLATFORM_PERMISSIONS,
  PLATFORM_ROLE_PERMISSIONS,
  PLATFORM_ROLES,
  SYSTEM_ROLE_KEYS,
  SYSTEM_ROLE_NAMES,
  SYSTEM_ROLE_PERMISSIONS,
  TENANT_PERMISSIONS,
} from "../../../src/core/authorization/index.js";
import { closeTestDb, openTestDb } from "../../helpers/db.js";

let db: Knex;
beforeAll(async () => {
  db = await openTestDb();
});
afterAll(() => closeTestDb(db));

// Migrations snapshot the catalogue as literals; this catches drift between
// the code catalogue and what the migrations put in the database.
describe("permission catalogue", () => {
  it("has exactly the code catalogue's tenant permissions in the database", async () => {
    const rows = await db("permissions").select("code");
    expect(rows.map((r) => r.code).sort()).toEqual(
      [...TENANT_PERMISSIONS].sort(),
    );
  });

  it("seeds every system role with its default permissions", async () => {
    for (const key of SYSTEM_ROLE_KEYS) {
      const role = await db("roles").where({ system_key: key }).first();
      expect(role).toMatchObject({
        name: SYSTEM_ROLE_NAMES[key],
        organization_id: null,
      });
      const codes = await db("role_permissions")
        .where({ role_id: role.id })
        .pluck("permission_code");
      expect(codes.sort()).toEqual([...SYSTEM_ROLE_PERMISSIONS[key]].sort());
    }
  });

  it("matches the database's plan feature gates", async () => {
    const rows = await db("permissions")
      .whereNotNull("feature_key")
      .select("code", "feature_key");
    expect(
      Object.fromEntries(rows.map((r) => [r.code, r.feature_key])),
    ).toEqual(PERMISSION_FEATURE_KEYS);
  });

  it("gives every platform role only known platform codes, and nobody impersonation", () => {
    for (const role of PLATFORM_ROLES) {
      for (const code of PLATFORM_ROLE_PERMISSIONS[role]) {
        expect(PLATFORM_PERMISSIONS).toContain(code);
      }
      expect(PLATFORM_ROLE_PERMISSIONS[role]).not.toContain(
        "platform.support.impersonate",
      );
    }
  });

  it("gives parents only their own trips and live position (review C3/C4)", () => {
    expect([...SYSTEM_ROLE_PERMISSIONS.parent].sort()).toEqual([
      "tracking.live.own",
      "trip.view.own",
    ]);
  });
});
