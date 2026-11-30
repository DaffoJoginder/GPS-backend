import type { Knex } from "knex";

/**
 * Pick-up / drop points of a site. Each stop has a geofence radius (10–2000 m)
 * that telemetry (Phase 7) uses to detect arrival. The composite foreign key
 * keeps a stop in its site's organisation; (organization_id, id) is unique so
 * route_stops, passenger_transport and trip events can reference a stop of
 * the same organisation.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("stops", (table) => {
    table.uuid("id").primary().defaultTo(knex.raw("gen_random_uuid()"));
    table
      .uuid("organization_id")
      .notNullable()
      .references("id")
      .inTable("organizations")
      .onDelete("CASCADE");
    table.uuid("site_id").notNullable();
    table.text("name").notNullable();
    table.text("landmark");
    table.double("latitude").notNullable();
    table.double("longitude").notNullable();
    table.integer("radius_meters").notNullable();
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
    `ALTER TABLE stops ADD CONSTRAINT stops_values_check CHECK (
      latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180
      AND radius_meters BETWEEN 10 AND 2000)`,
  );
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("stops");
}
