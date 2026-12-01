import type { Knex } from "knex";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { TenantRepository } from "../../../src/core/repository/index.js";
import { cleanDb, closeTestDb, openTestDb } from "../../helpers/db.js";
import { seedOrg, seedSite } from "../../helpers/fixtures.js";

interface SiteRow {
  id: string;
  organization_id: string;
  name: string;
  code: string;
}

let db: Knex;
beforeAll(async () => {
  db = await openTestDb();
});
afterEach(() => cleanDb(db));
afterAll(() => closeTestDb(db));

describe("TenantRepository", () => {
  it("never reads, updates or deletes another organisation's row", async () => {
    const alpha = await seedOrg(db, "alpha");
    const beta = await seedOrg(db, "beta");
    const betaSite = await seedSite(db, beta, "B");
    const repo = new TenantRepository<SiteRow>(db, "sites");

    expect(await repo.findById(alpha, betaSite)).toBeUndefined();
    expect(await repo.findByIds(alpha, [betaSite])).toEqual([]);
    expect(
      await repo.update(alpha, betaSite, { name: "hijacked" }),
    ).toBeUndefined();
    expect(await repo.delete(alpha, betaSite)).toBe(false);
    expect((await repo.findById(beta, betaSite))?.name).toBe("Site B");
    expect(await repo.count(alpha)).toBe(0);
  });

  it("forces organization_id on insert and ignores it in an update patch", async () => {
    const alpha = await seedOrg(db, "alpha");
    const beta = await seedOrg(db, "beta");
    const repo = new TenantRepository<SiteRow>(db, "sites");

    const row = await repo.insert(alpha, { name: "N", code: "N" });
    expect(row.organization_id).toBe(alpha);
    await repo.update(alpha, row.id, {
      organization_id: beta,
    } as Partial<SiteRow>);
    expect((await repo.findById(alpha, row.id))?.organization_id).toBe(alpha);
  });

  it("throws without an orgId instead of querying every tenant", async () => {
    const repo = new TenantRepository<SiteRow>(db, "sites");
    await expect(repo.find("")).rejects.toThrow("an orgId is required");
  });

  it("paginates within the organisation", async () => {
    const alpha = await seedOrg(db, "alpha");
    const beta = await seedOrg(db, "beta");
    await seedSite(db, alpha, "A1");
    await seedSite(db, alpha, "A2");
    await seedSite(db, beta, "B1");
    const repo = new TenantRepository<SiteRow>(db, "sites");
    const page = await repo.paginate(alpha, {
      page: 1,
      pageSize: 1,
      orderBy: [{ column: "code", direction: "asc" }],
    });
    expect(page.total).toBe(2);
    expect(page.data.map((s) => s.code)).toEqual(["A1"]);
  });
});
