/** Applied once at boot. Module 06 · Transport: Stops, Routes & Trips. */
export const TRANSPORT_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS stops (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  site_id uuid NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  name text NOT NULL,
  landmark text,
  latitude double precision NOT NULL,
  longitude double precision NOT NULL,
  radius_meters int NOT NULL,
  kind text NOT NULL DEFAULT 'STOP',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS stops_site_idx ON stops (site_id);
CREATE UNIQUE INDEX IF NOT EXISTS stops_site_anchor_uidx ON stops (site_id) WHERE kind = 'SCHOOL';

CREATE TABLE IF NOT EXISTS routes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  site_id uuid NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  code text NOT NULL,
  name text NOT NULL,
  shift text NOT NULL,
  direction text NOT NULL,
  days_of_week int[] NOT NULL,
  default_vehicle_id uuid REFERENCES vehicles(id) ON DELETE SET NULL,
  active boolean NOT NULL DEFAULT true,
  distance_km double precision,
  duration_minutes int,
  polyline text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS routes_site_code_uidx ON routes (site_id, code);
CREATE INDEX IF NOT EXISTS routes_site_idx ON routes (site_id);

CREATE TABLE IF NOT EXISTS route_stops (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  route_id uuid NOT NULL REFERENCES routes(id) ON DELETE CASCADE,
  stop_id uuid NOT NULL REFERENCES stops(id) ON DELETE RESTRICT,
  sequence int NOT NULL,
  scheduled_time text NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS route_stops_route_seq_uidx ON route_stops (route_id, sequence);
CREATE INDEX IF NOT EXISTS route_stops_route_idx ON route_stops (route_id);

CREATE TABLE IF NOT EXISTS trips (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  site_id uuid NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  route_id uuid NOT NULL REFERENCES routes(id) ON DELETE CASCADE,
  trip_date date NOT NULL,
  status text NOT NULL DEFAULT 'SCHEDULED',
  vehicle_id uuid REFERENCES vehicles(id) ON DELETE SET NULL,
  driver_id uuid REFERENCES users(id) ON DELETE SET NULL,
  attendant_id uuid REFERENCES users(id) ON DELETE SET NULL,
  planned_start timestamptz,
  planned_end timestamptz,
  started_at timestamptz,
  ended_at timestamptz,
  warning text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS trips_route_date_uidx ON trips (route_id, trip_date);
CREATE INDEX IF NOT EXISTS trips_site_date_status_idx ON trips (site_id, trip_date, status);

CREATE TABLE IF NOT EXISTS trip_stop_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id uuid NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  stop_id uuid NOT NULL REFERENCES stops(id) ON DELETE RESTRICT,
  sequence int NOT NULL,
  scheduled_at timestamptz NOT NULL,
  arrived_at timestamptz,
  departed_at timestamptz,
  delay_seconds int,
  status text NOT NULL DEFAULT 'PENDING',
  dwell_started_at timestamptz
);
CREATE INDEX IF NOT EXISTS trip_stop_events_trip_idx ON trip_stop_events (trip_id, sequence);
`;
