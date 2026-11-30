import type { Knex } from "knex";

/**
 * Routes of a site: a shift and direction, the weekdays they run
 * (0 = Sunday … 6 = Saturday) and an optional default vehicle that trip
 * generation puts on each trip. Codes are unique per site and stored upper
 * case. Deactivating a route stops trip generation; deleting it is refused
 * while it has history (see the transport module).
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("routes", (table) => {
    table.uuid("id").primary().defaultTo(knex.raw("gen_random_uuid()"));
    table
      .uuid("organization_id")
      .notNullable()
      .references("id")
      .inTable("organizations")
      .onDelete("CASCADE");
    table.uuid("site_id").notNullable();
    table.text("code").notNullable();
    table.text("name").notNullable();
    table.text("shift").notNullable();
    table.text("direction").notNullable();
    table.specificType("days_of_week", "smallint[]").notNullable();
    table.uuid("default_vehicle_id");
    table.boolean("active").notNullable().defaultTo(true);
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
    table
      .foreign(["organization_id", "default_vehicle_id"])
      .references(["organization_id", "id"])
      .inTable("vehicles");
    table.unique(["organization_id", "id"]);
    table.unique(["site_id", "code"]);
    table.index(["organization_id", "site_id"]);
    table.index(["default_vehicle_id"]);
  });
  await knex.raw(
    "ALTER TABLE routes ADD CONSTRAINT routes_shift_check CHECK (shift IN ('MORNING', 'AFTERNOON', 'EVENING', 'SPECIAL'))",
  );
  await knex.raw(
    "ALTER TABLE routes ADD CONSTRAINT routes_direction_check CHECK (direction IN ('PICKUP', 'DROP'))",
  );
  await knex.raw(
    `ALTER TABLE routes ADD CONSTRAINT routes_days_check CHECK (
      cardinality(days_of_week) BETWEEN 1 AND 7 AND days_of_week <@ ARRAY[0,1,2,3,4,5,6]::smallint[])`,
  );
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("routes");
}
