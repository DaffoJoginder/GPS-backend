import type { Knex } from "knex";

/**
 * The latest known location of each vehicle, written by the telemetry worker
 * under a row lock with monotonic guards: recorded_at only moves forward, an
 * LBS estimate never replaces a GPS fix fresher than the LBS window
 * (gps_recorded_at), and backlog/historical fixes never touch it.
 * movement_state is MOVING/IDLE/STOPPED from the fix; OFFLINE is derived at
 * read time from device_status (online, last_seen_at), never stored.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("vehicle_live_status", (table) => {
    table.uuid("vehicle_id").primary();
    table
      .uuid("organization_id")
      .notNullable()
      .references("id")
      .inTable("organizations")
      .onDelete("CASCADE");
    table.uuid("device_id");
    table.double("lat").notNullable();
    table.double("lng").notNullable();
    table.float("speed_kmph");
    table.smallint("heading");
    table.smallint("satellites");
    table.boolean("ignition");
    table.text("movement_state").notNullable();
    table.text("location_source").notNullable().defaultTo("GPS");
    table.float("accuracy_m");
    table.timestamp("recorded_at", { useTz: true }).notNullable();
    table.timestamp("gps_recorded_at", { useTz: true });
    table.uuid("trip_id");
    table.uuid("route_id");
    table
      .timestamp("updated_at", { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
    table
      .foreign(["organization_id", "vehicle_id"])
      .references(["organization_id", "id"])
      .inTable("vehicles")
      .onDelete("CASCADE");
    table.index(["organization_id"]);
  });
  await knex.raw(
    "ALTER TABLE vehicle_live_status ADD CONSTRAINT vehicle_live_status_state_check CHECK (movement_state IN ('MOVING', 'IDLE', 'STOPPED'))",
  );
  // The worker looks up a vehicle's running trip on every batch.
  await knex.raw(
    "CREATE INDEX trips_in_progress_vehicle_idx ON trips (vehicle_id) WHERE status = 'IN_PROGRESS'",
  );
  await knex.raw(
    "ALTER TABLE vehicle_live_status ADD CONSTRAINT vehicle_live_status_source_check CHECK (location_source IN ('GPS', 'LBS'))",
  );
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw("DROP INDEX IF EXISTS trips_in_progress_vehicle_idx");
  await knex.schema.dropTableIfExists("vehicle_live_status");
}
