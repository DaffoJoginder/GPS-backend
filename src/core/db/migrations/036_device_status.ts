import type { Knex } from "knex";

/**
 * Connectivity and health of a tracker, written only by the telemetry worker
 * from gps.status.v1 (online/offline, battery, power, SIM) and from every
 * other message's arrival (last_seen_at). One row per device, created on the
 * first message. Times are gateway server times, so `last_seen_at` has one
 * meaning (the old code wrote device time from the backend and server time
 * from the gateway into the same Valkey key). `status_at` orders status
 * events: an older one never overwrites a newer one.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("device_status", (table) => {
    table
      .uuid("device_id")
      .primary()
      .references("id")
      .inTable("devices")
      .onDelete("CASCADE");
    table.boolean("online").notNullable().defaultTo(false);
    table.timestamp("last_seen_at", { useTz: true });
    table.timestamp("status_at", { useTz: true });
    table.text("status_reason");
    table.boolean("ignition");
    table.double("battery_voltage");
    table.smallint("battery_percent");
    table.double("external_voltage");
    table.boolean("external_power");
    table.smallint("gsm_signal");
    table.boolean("fuel_cut");
    table.boolean("armed");
    table.text("iccid");
    table.text("imsi");
    table
      .timestamp("updated_at", { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
  });
  // The offline sweep looks for online devices that went silent.
  await knex.raw(
    "CREATE INDEX device_status_online_seen_idx ON device_status (last_seen_at) WHERE online",
  );
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("device_status");
}
