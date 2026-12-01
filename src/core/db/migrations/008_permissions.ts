import type { Knex } from "knex";

export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("permissions", (table) => {
    table.text("code").primary();
    table.text("module").notNullable();
    // Plan feature that gates this permission (Phase 2 plans); NULL when ungated.
    table.text("feature_key");
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("permissions");
}
