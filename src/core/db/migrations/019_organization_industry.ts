import type { Knex } from "knex";

// Frozen copy of core/authorization/entitlements.ts MODULES_BY_INDUSTRY.
const CORE = ["sites", "fleet", "transport", "tracking", "alerts"];
const MODULES: Record<string, string[]> = {
  SCHOOL: [...CORE, "passengers"],
  SHUTTLE: [...CORE, "passengers"],
  FLEET: CORE,
};

/** Industry becomes a closed list, and organisations without modules get their industry's set. */
export async function up(knex: Knex): Promise<void> {
  await knex("organizations")
    .whereNotIn("industry", Object.keys(MODULES))
    .update({ industry: "SCHOOL" });
  await knex.raw(
    "ALTER TABLE organizations ADD CONSTRAINT organizations_industry_check CHECK (industry IN ('SCHOOL', 'SHUTTLE', 'FLEET'))",
  );
  for (const [industry, modules] of Object.entries(MODULES)) {
    await knex("organizations")
      .where({ industry })
      .whereRaw("cardinality(enabled_modules) = 0")
      .update({ enabled_modules: modules });
  }
}

export async function down(knex: Knex): Promise<void> {
  // The module backfill is kept: an empty list already meant "industry default".
  await knex.raw(
    "ALTER TABLE organizations DROP CONSTRAINT organizations_industry_check",
  );
}
