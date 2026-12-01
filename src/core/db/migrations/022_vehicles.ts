import type { Knex } from "knex";

/**
 * Fleet vehicles. Registration numbers are stored normalised (upper case, no
 * spaces) and unique per organisation among vehicles that aren't deleted;
 * deletion is soft so later history (trips, positions) keeps its vehicle.
 * A vehicle without a site is visible to ORG-scoped staff only.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("vehicles", (table) => {
    table.uuid("id").primary().defaultTo(knex.raw("gen_random_uuid()"));
    table
      .uuid("organization_id")
      .notNullable()
      .references("id")
      .inTable("organizations")
      .onDelete("CASCADE");
    table.uuid("site_id");
    table.text("registration_number").notNullable();
    table.text("type").notNullable();
    table.text("make");
    table.text("model");
    table.integer("year");
    table.integer("seating_capacity").notNullable();
    table.text("colour");
    table.text("fuel");
    table.integer("overspeed_limit_kmh");
    table.text("status").notNullable().defaultTo("ACTIVE");
    table.timestamp("deleted_at", { useTz: true });
    table
      .timestamp("created_at", { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
    table
      .timestamp("updated_at", { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
    table
      .foreign(["organization_id", "site_id"])
      .references(["organization_id", "id"])
      .inTable("sites");
    table.unique(["organization_id", "id"]);
    table.index(["organization_id", "site_id"]);
  });
  await knex.raw(
    "CREATE UNIQUE INDEX vehicles_org_registration_uidx ON vehicles (organization_id, registration_number) WHERE deleted_at IS NULL",
  );
  await knex.raw(
    "ALTER TABLE vehicles ADD CONSTRAINT vehicles_status_check CHECK (status IN ('ACTIVE', 'INACTIVE', 'MAINTENANCE'))",
  );
  await knex.raw(
    `ALTER TABLE vehicles ADD CONSTRAINT vehicles_numbers_check CHECK (
      seating_capacity BETWEEN 1 AND 200
      AND (overspeed_limit_kmh IS NULL OR overspeed_limit_kmh BETWEEN 1 AND 200)
      AND (year IS NULL OR year BETWEEN 1950 AND 2100))`,
  );
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("vehicles");
}
