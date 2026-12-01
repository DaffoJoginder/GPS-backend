import type { Knex } from "knex";

/**
 * Which route and stop a passenger is picked up at and dropped at, for a
 * date range. A change closes the current row (valid_to) and inserts a new
 * one, so history is kept. Either leg may be empty, not both. That the stop
 * is on the route and in the passenger's site is checked by the service.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("passenger_transport", (table) => {
    table.uuid("id").primary().defaultTo(knex.raw("gen_random_uuid()"));
    table
      .uuid("organization_id")
      .notNullable()
      .references("id")
      .inTable("organizations")
      .onDelete("CASCADE");
    table.uuid("passenger_id").notNullable();
    table.uuid("pickup_route_id");
    table.uuid("pickup_stop_id");
    table.uuid("drop_route_id");
    table.uuid("drop_stop_id");
    table.date("valid_from").notNullable();
    table.date("valid_to");
    table.uuid("created_by");
    table
      .timestamp("created_at", { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
    table
      .foreign(["organization_id", "passenger_id"])
      .references(["organization_id", "id"])
      .inTable("passengers")
      .onDelete("CASCADE");
    for (const kind of ["pickup", "drop"]) {
      table
        .foreign(["organization_id", `${kind}_route_id`])
        .references(["organization_id", "id"])
        .inTable("routes")
        .onDelete("RESTRICT");
      table
        .foreign(["organization_id", `${kind}_stop_id`])
        .references(["organization_id", "id"])
        .inTable("stops")
        .onDelete("RESTRICT");
    }
    table.index(["passenger_id"]);
    table.index(["pickup_route_id"]);
    table.index(["drop_route_id"]);
  });
  await knex.raw(
    `ALTER TABLE passenger_transport ADD CONSTRAINT passenger_transport_legs_check CHECK (
      (pickup_route_id IS NULL) = (pickup_stop_id IS NULL)
      AND (drop_route_id IS NULL) = (drop_stop_id IS NULL)
      AND (pickup_route_id IS NOT NULL OR drop_route_id IS NOT NULL)
      AND (valid_to IS NULL OR valid_to >= valid_from))`,
  );
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("passenger_transport");
}
