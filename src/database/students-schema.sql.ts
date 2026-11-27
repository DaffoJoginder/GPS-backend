/** Applied once at boot. Passenger kernel + optional school profile. */
export const STUDENTS_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS passengers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  site_id uuid NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  external_id text NOT NULL,
  first_name text NOT NULL,
  last_name text,
  class text NOT NULL DEFAULT '',
  section text,
  photo_url text,
  status text NOT NULL DEFAULT 'ACTIVE',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS passengers_site_external_uidx ON passengers (site_id, external_id);
CREATE INDEX IF NOT EXISTS passengers_site_status_idx ON passengers (site_id, status);

CREATE TABLE IF NOT EXISTS school_student_profiles (
  passenger_id uuid PRIMARY KEY REFERENCES passengers(id) ON DELETE CASCADE,
  site_id uuid NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  admission_no text NOT NULL,
  class text,
  section text,
  board text
);
CREATE UNIQUE INDEX IF NOT EXISTS school_student_profiles_site_admission_uidx
  ON school_student_profiles (site_id, admission_no);

CREATE TABLE IF NOT EXISTS passenger_guardians (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  passenger_id uuid NOT NULL REFERENCES passengers(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  relation text NOT NULL,
  is_primary boolean NOT NULL DEFAULT false,
  receives_alerts boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS passenger_guardians_passenger_user_uidx ON passenger_guardians (passenger_id, user_id);
CREATE INDEX IF NOT EXISTS passenger_guardians_user_idx ON passenger_guardians (user_id);

CREATE TABLE IF NOT EXISTS passenger_transport (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  passenger_id uuid NOT NULL REFERENCES passengers(id) ON DELETE CASCADE,
  pickup_route_id uuid NOT NULL REFERENCES routes(id) ON DELETE RESTRICT,
  pickup_stop_id uuid NOT NULL REFERENCES stops(id) ON DELETE RESTRICT,
  drop_route_id uuid NOT NULL REFERENCES routes(id) ON DELETE RESTRICT,
  drop_stop_id uuid NOT NULL REFERENCES stops(id) ON DELETE RESTRICT,
  valid_from date NOT NULL,
  valid_to date,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS passenger_transport_passenger_idx ON passenger_transport (passenger_id);
CREATE INDEX IF NOT EXISTS passenger_transport_pickup_idx ON passenger_transport (pickup_route_id, pickup_stop_id);
CREATE INDEX IF NOT EXISTS passenger_transport_drop_idx ON passenger_transport (drop_route_id, drop_stop_id);

CREATE TABLE IF NOT EXISTS import_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  site_id uuid REFERENCES sites(id) ON DELETE SET NULL,
  job_type text NOT NULL DEFAULT 'STUDENTS',
  status text NOT NULL DEFAULT 'COMPLETED',
  progress int NOT NULL DEFAULT 0,
  total_rows int NOT NULL DEFAULT 0,
  committed int NOT NULL DEFAULT 0,
  failed int NOT NULL DEFAULT 0,
  error_csv text,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);
ALTER TABLE import_jobs ADD COLUMN IF NOT EXISTS job_type text NOT NULL DEFAULT 'STUDENTS';
ALTER TABLE import_jobs ADD COLUMN IF NOT EXISTS progress int NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS import_jobs_org_idx ON import_jobs (organization_id, created_at DESC);

CREATE TABLE IF NOT EXISTS trip_attendance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  trip_id uuid NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  passenger_id uuid NOT NULL REFERENCES passengers(id) ON DELETE CASCADE,
  stop_id uuid REFERENCES stops(id) ON DELETE SET NULL,
  event text NOT NULL,
  marked_at timestamptz NOT NULL,
  lat double precision,
  lng double precision,
  marked_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS trip_attendance_trip_passenger_event_uidx ON trip_attendance (trip_id, passenger_id, event);
CREATE INDEX IF NOT EXISTS trip_attendance_trip_idx ON trip_attendance (trip_id);
`;
