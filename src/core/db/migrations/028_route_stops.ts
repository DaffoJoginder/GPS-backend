import type { Knex } from "knex";

/**
 * The ordered stops of a route with their scheduled wall-clock time (HH:MM,
 * site time zone). The whole list is replaced in one transaction, so the
 * sequence is always 1..n; a stop appears at most once per route. A stop on
 * a route can't be deleted (RESTRICT).
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("route_stops", (table) => {
    table.uuid("id").primary().defaultTo(knex.raw("gen_random_uuid()"));
    table
      .uuid("organization_id")
      .notNullable()
      .references("id")
      .inTable("organizations")
      .onDelete("CASCADE");
    table.uuid("route_id").notNullable();
    table.uuid("stop_id").notNullable();
    table.integer("sequence").notNullable();
    table.text("scheduled_time").notNullable();
    table
      .foreign(["organization_id", "route_id"])
      .references(["organization_id", "id"])
      .inTable("routes")
      .onDelete("CASCADE");
    table
      .foreign(["organization_id", "stop_id"])
      .references(["organization_id", "id"])
      .inTable("stops")
      .onDelete("RESTRICT");
    table.unique(["route_id", "sequence"]);
    table.unique(["route_id", "stop_id"]);
    table.index(["stop_id"]);
  });
  await knex.raw(
    `ALTER TABLE route_stops ADD CONSTRAINT route_stops_values_check CHECK (
      sequence >= 1 AND scheduled_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')`,
  );
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("route_stops");
}
