import type { Knex } from "knex";

/**
 * Every stored fix, range-partitioned by month on recorded_at. The primary key
 * (device_id, recorded_at) is also the dedupe key: a redelivered message hits
 * ON CONFLICT DO NOTHING. A DEFAULT partition catches anything outside the
 * monthly partitions; the telemetry worker creates the current and next
 * months' partitions at start and daily (tracking/telemetry/partitions.ts),
 * so the default partition normally stays empty. Old months are removed by
 * dropping their partition (retention is an operator task; see README).
 *
 * recorded_at is the effective time: the device time, or the gateway's server
 * time when the device clock was too far in the future (time_corrected, with
 * the raw value kept in device_time). source = GPS or LBS (cell/Wi-Fi
 * estimate, accuracy_m set).
 */
export async function up(knex: Knex): Promise<void> {
  await knex.raw(`
    CREATE TABLE positions (
      organization_id uuid NOT NULL,
      vehicle_id uuid NOT NULL,
      device_id uuid NOT NULL,
      recorded_at timestamptz NOT NULL,
      device_time timestamptz NOT NULL,
      received_at timestamptz NOT NULL DEFAULT now(),
      lat double precision NOT NULL,
      lng double precision NOT NULL,
      speed_kmph real,
      heading smallint,
      altitude_m real,
      satellites smallint,
      gps_valid boolean NOT NULL DEFAULT true,
      ignition boolean,
      battery_voltage real,
      gsm_signal smallint,
      is_historical boolean NOT NULL DEFAULT false,
      time_corrected boolean NOT NULL DEFAULT false,
      source text NOT NULL DEFAULT 'GPS',
      accuracy_m real,
      PRIMARY KEY (device_id, recorded_at),
      CONSTRAINT positions_source_check CHECK (source IN ('GPS', 'LBS')),
      CONSTRAINT positions_vehicle_fk FOREIGN KEY (organization_id, vehicle_id)
        REFERENCES vehicles (organization_id, id) ON DELETE CASCADE
    ) PARTITION BY RANGE (recorded_at)`);
  await knex.raw(
    "CREATE TABLE positions_default PARTITION OF positions DEFAULT",
  );
  await knex.raw(
    "CREATE INDEX positions_vehicle_recorded_idx ON positions (vehicle_id, recorded_at)",
  );
  // Current and next two months, so a fresh install never writes to DEFAULT.
  await knex.raw(`
    DO $$
    DECLARE m date := date_trunc('month', now() AT TIME ZONE 'UTC')::date;
    BEGIN
      FOR i IN 0..2 LOOP
        EXECUTE format(
          'CREATE TABLE IF NOT EXISTS %I PARTITION OF positions FOR VALUES FROM (%L) TO (%L)',
          'positions_' || to_char(m + make_interval(months => i), 'YYYYMM'),
          (m + make_interval(months => i))::timestamp AT TIME ZONE 'UTC',
          (m + make_interval(months => i + 1))::timestamp AT TIME ZONE 'UTC');
      END LOOP;
    END $$`);
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw("DROP TABLE IF EXISTS positions CASCADE");
}
