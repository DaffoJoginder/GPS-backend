import type { Knex } from "knex";

/**
 * Alerts raised by the engine (telemetry, device alarms, offline sweep) and
 * by drivers/attendants (field SOS).
 *
 * Idempotency (review: duplicate SOS alerts + SMS on redelivery):
 * - dedupe_key is unique per organisation: `alarm:<device_alarm_id>`,
 *   `sos:<user>:<client request id>`, `overspeed:<vehicle>:<episode start>`,
 *   `offline:<vehicle>:<last seen>`, `status:<type>:<vehicle>:<status time>`,
 *   so a redelivered event can never insert twice;
 * - at most one unresolved alert per (vehicle, type), SOS excepted (every
 *   SOS is its own alert) — a repeat bumps `occurrences` instead.
 *
 * vehicle_alert_state holds the engine's per-vehicle overspeed state (the
 * old engine kept it in process memory, so a restart or a second replica
 * lost it). last_fix_at makes it monotonic: a replayed fix is ignored.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("alerts", (table) => {
    table.uuid("id").primary().defaultTo(knex.raw("gen_random_uuid()"));
    table
      .uuid("organization_id")
      .notNullable()
      .references("id")
      .inTable("organizations")
      .onDelete("CASCADE");
    table.uuid("site_id");
    table.uuid("vehicle_id").notNullable();
    table.uuid("trip_id");
    table.uuid("route_id");
    table.text("type").notNullable();
    table.text("severity").notNullable();
    table.text("status").notNullable().defaultTo("OPEN");
    table.text("source").notNullable();
    table.text("dedupe_key").notNullable();
    table.uuid("device_alarm_id");
    table.uuid("raised_by");
    table.double("lat");
    table.double("lng");
    table.jsonb("data").notNullable().defaultTo("{}");
    table.integer("occurrences").notNullable().defaultTo(1);
    table.timestamp("triggered_at", { useTz: true }).notNullable();
    table.timestamp("last_occurred_at", { useTz: true }).notNullable();
    table
      .timestamp("created_at", { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
    table.timestamp("acknowledged_at", { useTz: true });
    table.uuid("acknowledged_by");
    table.text("ack_note");
    table.timestamp("resolved_at", { useTz: true });
    table.uuid("resolved_by");
    table.text("resolution_note");
    table.boolean("auto_resolved").notNullable().defaultTo(false);
    table.unique(["organization_id", "id"]);
    table.unique(["organization_id", "dedupe_key"]);
    table
      .foreign(["organization_id", "vehicle_id"])
      .references(["organization_id", "id"])
      .inTable("vehicles")
      .onDelete("CASCADE");
    table
      .foreign("device_alarm_id")
      .references("id")
      .inTable("device_alarms")
      .onDelete("SET NULL");
    table.index(["organization_id", "created_at"]);
    table.index(["vehicle_id", "type", "created_at"]);
  });
  await knex.raw(`ALTER TABLE alerts
    ADD CONSTRAINT alerts_type_check CHECK (type IN ('OVERSPEED','SOS','DEVICE_OFFLINE','POWER_CUT','LOW_BATTERY','TAMPER','GEOFENCE_ENTER','GEOFENCE_EXIT')),
    ADD CONSTRAINT alerts_severity_check CHECK (severity IN ('INFO','WARNING','CRITICAL')),
    ADD CONSTRAINT alerts_status_check CHECK (status IN ('OPEN','ACKNOWLEDGED','RESOLVED')),
    ADD CONSTRAINT alerts_source_check CHECK (source IN ('DEVICE','TELEMETRY','FIELD','SYSTEM'))`);
  // Site, trip, route and the acting users are kept for history: cleared, not cascaded.
  await knex.raw(`ALTER TABLE alerts
    ADD CONSTRAINT alerts_site_fk FOREIGN KEY (organization_id, site_id) REFERENCES sites (organization_id, id) ON DELETE SET NULL (site_id),
    ADD CONSTRAINT alerts_trip_fk FOREIGN KEY (organization_id, trip_id) REFERENCES trips (organization_id, id) ON DELETE SET NULL (trip_id),
    ADD CONSTRAINT alerts_route_fk FOREIGN KEY (organization_id, route_id) REFERENCES routes (organization_id, id) ON DELETE SET NULL (route_id),
    ADD CONSTRAINT alerts_raised_by_fk FOREIGN KEY (organization_id, raised_by) REFERENCES users (organization_id, id) ON DELETE SET NULL (raised_by),
    ADD CONSTRAINT alerts_acknowledged_by_fk FOREIGN KEY (organization_id, acknowledged_by) REFERENCES users (organization_id, id) ON DELETE SET NULL (acknowledged_by),
    ADD CONSTRAINT alerts_resolved_by_fk FOREIGN KEY (organization_id, resolved_by) REFERENCES users (organization_id, id) ON DELETE SET NULL (resolved_by)`);
  await knex.raw(
    "CREATE UNIQUE INDEX alerts_open_vehicle_type_uidx ON alerts (vehicle_id, type) WHERE status <> 'RESOLVED' AND type <> 'SOS'",
  );
  await knex.raw(
    "CREATE INDEX alerts_org_unresolved_idx ON alerts (organization_id, created_at DESC) WHERE status <> 'RESOLVED'",
  );

  await knex.schema.createTable("vehicle_alert_state", (table) => {
    table.uuid("vehicle_id").primary();
    table
      .uuid("organization_id")
      .notNullable()
      .references("id")
      .inTable("organizations")
      .onDelete("CASCADE");
    table.timestamp("last_fix_at", { useTz: true }).notNullable();
    table.timestamp("overspeed_since", { useTz: true });
    table.float("overspeed_peak_kmph");
    table.boolean("overspeed_alerted").notNullable().defaultTo(false);
    table
      .timestamp("updated_at", { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
    table
      .foreign(["organization_id", "vehicle_id"])
      .references(["organization_id", "id"])
      .inTable("vehicles")
      .onDelete("CASCADE");
  });
  // The offline sweep looks for installed devices silent past a cutoff.
  await knex.raw(
    "CREATE INDEX device_status_last_seen_idx ON device_status (last_seen_at)",
  );
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw("DROP INDEX IF EXISTS device_status_last_seen_idx");
  await knex.schema.dropTableIfExists("vehicle_alert_state");
  await knex.schema.dropTableIfExists("alerts");
}
