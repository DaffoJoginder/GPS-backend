import type { Knex } from "knex";

/**
 * Sites become fully managed (Phase 3): a soft-deleted site frees its code,
 * coordinates come in valid pairs, and (organization_id, id) is unique so
 * child tables can reference a site *of the same organisation* with a
 * composite foreign key.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.raw("DROP INDEX sites_org_code_uidx");
  await knex.raw(
    "CREATE UNIQUE INDEX sites_org_code_uidx ON sites (organization_id, lower(code)) WHERE deleted_at IS NULL",
  );
  await knex.raw(
    `ALTER TABLE sites ADD CONSTRAINT sites_coordinates_check CHECK (
      (latitude IS NULL AND longitude IS NULL)
      OR (latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180))`,
  );
  await knex.raw(
    "ALTER TABLE sites ADD CONSTRAINT sites_org_id_key UNIQUE (organization_id, id)",
  );
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw("ALTER TABLE sites DROP CONSTRAINT sites_org_id_key");
  await knex.raw("ALTER TABLE sites DROP CONSTRAINT sites_coordinates_check");
  await knex.raw("DROP INDEX sites_org_code_uidx");
  await knex.raw(
    "CREATE UNIQUE INDEX sites_org_code_uidx ON sites (organization_id, lower(code))",
  );
}
