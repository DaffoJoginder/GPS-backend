import type { Knex } from "knex";

/**
 * One run of a route on a date. UNIQUE (route_id, trip_date) makes trip
 * generation idempotent (ON CONFLICT DO NOTHING), whichever instance or
 * request generates first. Crew are staff profiles (Phase 4), not users.
 * `note` holds a message key the UI translates (missed, auto-ended, vehicle
 * unavailable at generation time).
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("trips", (table) => {
    table.uuid("id").primary().defaultTo(knex.raw("gen_random_uuid()"));
    table
      .uuid("organization_id")
      .notNullable()
      .references("id")
      .inTable("organizations")
      .onDelete("CASCADE");
    table.uuid("site_id").notNullable();
    table.uuid("route_id").notNullable();
    table.date("trip_date").notNullable();
    table.text("status").notNullable().defaultTo("SCHEDULED");
    table.uuid("vehicle_id");
    table.uuid("driver_staff_id");
    table.uuid("attendant_staff_id");
    table.timestamp("planned_start", { useTz: true }).notNullable();
    table.timestamp("planned_end", { useTz: true }).notNullable();
    table.timestamp("started_at", { useTz: true });
    table.timestamp("ended_at", { useTz: true });
    table.text("note");
    table.text("cancel_reason");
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
      .foreign(["organization_id", "route_id"])
      .references(["organization_id", "id"])
      .inTable("routes")
      .onDelete("CASCADE");
    table
      .foreign(["organization_id", "vehicle_id"])
      .references(["organization_id", "id"])
      .inTable("vehicles");
    table
      .foreign(["organization_id", "driver_staff_id"])
      .references(["organization_id", "id"])
      .inTable("staff_profiles");
    table
      .foreign(["organization_id", "attendant_staff_id"])
      .references(["organization_id", "id"])
      .inTable("staff_profiles");
    table.unique(["organization_id", "id"]);
    table.unique(["route_id", "trip_date"]);
    table.index(["organization_id", "trip_date", "site_id"]);
    table.index(["status", "planned_start"]);
  });
  await knex.raw(
    "ALTER TABLE trips ADD CONSTRAINT trips_status_check CHECK (status IN ('SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'MISSED', 'CANCELLED'))",
  );
  await knex.raw(
    "ALTER TABLE trips ADD CONSTRAINT trips_planned_check CHECK (planned_end >= planned_start)",
  );
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("trips");
}
