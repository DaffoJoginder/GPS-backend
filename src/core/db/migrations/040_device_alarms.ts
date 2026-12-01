import type { Knex } from "knex";

/**
 * Raw alarms reported by trackers (gps.alarm.v1: SOS, power cut, ...),
 * stored once per (device, device time, code) so a redelivered message is a
 * no-op (the old code raised duplicate SOS alerts on redelivery). Phase 8
 * (alerts) turns them into alerts and sets processed_at. vehicle_id is the
 * vehicle the tracker was installed on when it arrived; lat/lng fall back to
 * the vehicle's live position when the packet had none.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("device_alarms", (table) => {
    table.uuid("id").primary().defaultTo(knex.raw("gen_random_uuid()"));
    table
      .uuid("organization_id")
      .notNullable()
      .references("id")
      .inTable("organizations")
      .onDelete("CASCADE");
    table
      .uuid("device_id")
      .notNullable()
      .references("id")
      .inTable("devices")
      .onDelete("CASCADE");
    table.uuid("vehicle_id");
    table.text("protocol").notNullable();
    table.integer("alarm_code").notNullable();
    table.text("alarm_name");
    table.timestamp("device_time", { useTz: true }).notNullable();
    table.timestamp("server_time", { useTz: true }).notNullable();
    table.double("lat");
    table.double("lng");
    table
      .timestamp("received_at", { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
    table.timestamp("processed_at", { useTz: true });
    table.unique(["device_id", "device_time", "alarm_code"]);
    table.index(["organization_id", "received_at"]);
  });
  // Only vehicle_id is cleared when the vehicle goes (organization_id stays).
  await knex.raw(
    "ALTER TABLE device_alarms ADD CONSTRAINT device_alarms_vehicle_fk FOREIGN KEY (organization_id, vehicle_id) REFERENCES vehicles (organization_id, id) ON DELETE SET NULL (vehicle_id)",
  );
  await knex.raw(
    "CREATE INDEX device_alarms_unprocessed_idx ON device_alarms (received_at) WHERE processed_at IS NULL",
  );
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("device_alarms");
}
