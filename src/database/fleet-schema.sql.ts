/** Applied once at boot. Module 05 · Fleet Management. */
export const FLEET_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS vehicles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  site_id uuid REFERENCES sites(id) ON DELETE SET NULL,
  registration_number text NOT NULL,
  type text NOT NULL,
  make text,
  model text,
  year int,
  seating_capacity int NOT NULL,
  colour text,
  fuel text,
  overspeed_limit_kmh int,
  status text NOT NULL DEFAULT 'ACTIVE',
  routes int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS vehicles_org_reg_uidx ON vehicles (organization_id, registration_number);
CREATE INDEX IF NOT EXISTS vehicles_org_site_idx ON vehicles (organization_id, site_id);

CREATE TABLE IF NOT EXISTS vehicle_devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vehicle_id uuid NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  device_id uuid NOT NULL REFERENCES devices(id) ON DELETE RESTRICT,
  installed_at timestamptz NOT NULL DEFAULT now(),
  removed_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS vehicle_devices_active_vehicle_uidx
  ON vehicle_devices (vehicle_id) WHERE removed_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS vehicle_devices_active_device_uidx
  ON vehicle_devices (device_id) WHERE removed_at IS NULL;
CREATE INDEX IF NOT EXISTS vehicle_devices_vehicle_idx ON vehicle_devices (vehicle_id, installed_at);

CREATE TABLE IF NOT EXISTS staff_profiles (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  role text NOT NULL,
  licence_number text,
  licence_expiry date,
  joining_date date NOT NULL,
  emergency_contact_name text,
  emergency_contact_phone text
);

CREATE TABLE IF NOT EXISTS vehicle_staff (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vehicle_id uuid NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  assignment_role text NOT NULL,
  valid_from date NOT NULL,
  valid_to date
);
CREATE INDEX IF NOT EXISTS vehicle_staff_vehicle_idx ON vehicle_staff (vehicle_id);
`;
