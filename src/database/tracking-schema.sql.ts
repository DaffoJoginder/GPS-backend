/** Applied once at boot. Module 09 · Telemetry & Live Tracking. */
export const TRACKING_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS positions (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  vehicle_id uuid NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  device_id uuid NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  recorded_at timestamptz NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  lat double precision NOT NULL,
  lng double precision NOT NULL,
  speed_kmph double precision,
  heading int,
  satellites int,
  gps_valid boolean NOT NULL DEFAULT true,
  ignition boolean,
  battery_voltage double precision,
  gsm_signal int,
  is_historical boolean NOT NULL DEFAULT false,
  movement_state text,
  PRIMARY KEY (id, recorded_at),
  UNIQUE (device_id, recorded_at)
) PARTITION BY RANGE (recorded_at);

CREATE TABLE IF NOT EXISTS positions_default PARTITION OF positions DEFAULT;

CREATE INDEX IF NOT EXISTS positions_vehicle_recorded_idx ON positions (vehicle_id, recorded_at);
CREATE INDEX IF NOT EXISTS positions_org_recorded_idx ON positions (organization_id, recorded_at);

CREATE TABLE IF NOT EXISTS vehicle_live_status (
  vehicle_id uuid PRIMARY KEY REFERENCES vehicles(id) ON DELETE CASCADE,
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  site_id uuid,
  device_id uuid,
  imei text,
  lat double precision,
  lng double precision,
  speed_kmph double precision,
  heading int,
  ignition boolean,
  battery_voltage double precision,
  gsm_signal int,
  satellites int,
  gps_valid boolean,
  movement_state text NOT NULL DEFAULT 'OFFLINE',
  recorded_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  trip_id uuid,
  route_id uuid
);
CREATE INDEX IF NOT EXISTS vehicle_live_status_org_idx ON vehicle_live_status (organization_id, movement_state);

CREATE TABLE IF NOT EXISTS vehicle_daily_distance (
  vehicle_id uuid NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  day date NOT NULL,
  distance_m double precision NOT NULL DEFAULT 0,
  PRIMARY KEY (vehicle_id, day)
);
`;
