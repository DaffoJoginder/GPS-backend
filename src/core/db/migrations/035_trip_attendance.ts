import type { Knex } from "knex";

/**
 * Boarding marks. UNIQUE (trip_id, passenger_id, event) makes marking
 * idempotent: a retried or re-synced mark (offline field app) inserts
 * nothing. marked_at is the device's time of the mark; created_at when it
 * reached the server.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("trip_attendance", (table) => {
    table.uuid("id").primary().defaultTo(knex.raw("gen_random_uuid()"));
    table
      .uuid("organization_id")
      .notNullable()
      .references("id")
      .inTable("organizations")
      .onDelete("CASCADE");
    table.uuid("trip_id").notNullable();
    table.uuid("passenger_id").notNullable();
    table.uuid("stop_id");
    table.text("event").notNullable();
    table.timestamp("marked_at", { useTz: true }).notNullable();
    table.double("latitude");
    table.double("longitude");
    table.uuid("marked_by");
    table
      .timestamp("created_at", { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
    table
      .foreign(["organization_id", "trip_id"])
      .references(["organization_id", "id"])
      .inTable("trips")
      .onDelete("CASCADE");
    table
      .foreign(["organization_id", "passenger_id"])
      .references(["organization_id", "id"])
      .inTable("passengers")
      .onDelete("CASCADE");
    table
      .foreign(["organization_id", "stop_id"])
      .references(["organization_id", "id"])
      .inTable("stops");
    table.unique(["trip_id", "passenger_id", "event"]);
    table.index(["passenger_id"]);
  });
  await knex.raw(
    "ALTER TABLE trip_attendance ADD CONSTRAINT trip_attendance_event_check CHECK (event IN ('BOARDED', 'ALIGHTED', 'ABSENT'))",
  );
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("trip_attendance");
}
