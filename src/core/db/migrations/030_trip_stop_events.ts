import type { Knex } from "knex";

/**
 * Per-stop progress of a trip, copied from the route's stops when the trip is
 * generated (so later route edits don't rewrite history). Telemetry (Phase 7)
 * fills arrived/departed/delay; until then rows stay PENDING.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("trip_stop_events", (table) => {
    table.uuid("id").primary().defaultTo(knex.raw("gen_random_uuid()"));
    table
      .uuid("organization_id")
      .notNullable()
      .references("id")
      .inTable("organizations")
      .onDelete("CASCADE");
    table.uuid("trip_id").notNullable();
    table.uuid("stop_id").notNullable();
    table.integer("sequence").notNullable();
    table.timestamp("scheduled_at", { useTz: true }).notNullable();
    table.timestamp("arrived_at", { useTz: true });
    table.timestamp("departed_at", { useTz: true });
    table.integer("delay_seconds");
    table.text("status").notNullable().defaultTo("PENDING");
    table.timestamp("dwell_started_at", { useTz: true });
    table
      .foreign(["organization_id", "trip_id"])
      .references(["organization_id", "id"])
      .inTable("trips")
      .onDelete("CASCADE");
    table
      .foreign(["organization_id", "stop_id"])
      .references(["organization_id", "id"])
      .inTable("stops")
      .onDelete("RESTRICT");
    table.unique(["trip_id", "sequence"]);
    table.index(["stop_id"]);
  });
  await knex.raw(
    "ALTER TABLE trip_stop_events ADD CONSTRAINT trip_stop_events_status_check CHECK (status IN ('PENDING', 'ARRIVED', 'DEPARTED', 'SKIPPED'))",
  );
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("trip_stop_events");
}
