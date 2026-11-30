import type { Knex } from "knex";

/**
 * Device install history. An open row (removed_at IS NULL) is the current
 * install: the two partial unique indexes allow one active device per
 * vehicle and one active vehicle per device, so even a race between two
 * installs can't double up. Rows are never deleted while the device exists.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("vehicle_devices", (table) => {
    table.uuid("id").primary().defaultTo(knex.raw("gen_random_uuid()"));
    table
      .uuid("organization_id")
      .notNullable()
      .references("id")
      .inTable("organizations")
      .onDelete("CASCADE");
    table.uuid("vehicle_id").notNullable();
    table
      .uuid("device_id")
      .notNullable()
      .references("id")
      .inTable("devices")
      .onDelete("RESTRICT");
    table
      .timestamp("installed_at", { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
    table.timestamp("removed_at", { useTz: true });
    table.uuid("installed_by");
    table.uuid("removed_by");
    table
      .foreign(["organization_id", "vehicle_id"])
      .references(["organization_id", "id"])
      .inTable("vehicles")
      .onDelete("CASCADE");
    table.index(["vehicle_id", "installed_at"]);
  });
  await knex.raw(
    "CREATE UNIQUE INDEX vehicle_devices_active_vehicle_uidx ON vehicle_devices (vehicle_id) WHERE removed_at IS NULL",
  );
  await knex.raw(
    "CREATE UNIQUE INDEX vehicle_devices_active_device_uidx ON vehicle_devices (device_id) WHERE removed_at IS NULL",
  );
  await knex.raw(
    "ALTER TABLE vehicle_devices ADD CONSTRAINT vehicle_devices_period_check CHECK (removed_at IS NULL OR removed_at >= installed_at)",
  );
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("vehicle_devices");
}
