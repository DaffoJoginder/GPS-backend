/** Applied once at boot. Module 10 · Alerts. */
export const ALERTS_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS alert_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  site_id uuid REFERENCES sites(id) ON DELETE CASCADE,
  type text NOT NULL,
  threshold_value int,
  threshold_duration_seconds int,
  cooldown_seconds int NOT NULL DEFAULT 300,
  severity text NOT NULL,
  recipient_role_ids uuid[] NOT NULL DEFAULT '{}',
  channels text[] NOT NULL DEFAULT '{IN_APP}',
  notify_parents boolean NOT NULL DEFAULT false,
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS alert_rules_org_type_uidx
  ON alert_rules (organization_id, type) WHERE site_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS alert_rules_org_site_type_uidx
  ON alert_rules (organization_id, site_id, type) WHERE site_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  site_id uuid,
  vehicle_id uuid NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  trip_id uuid,
  type text NOT NULL,
  severity text NOT NULL,
  status text NOT NULL DEFAULT 'OPEN',
  lat double precision,
  lng double precision,
  data jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  acknowledged_at timestamptz,
  acknowledged_by uuid,
  ack_note text,
  resolved_at timestamptz,
  resolved_by uuid
);
CREATE INDEX IF NOT EXISTS alerts_org_created_idx ON alerts (organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS alerts_vehicle_type_idx ON alerts (vehicle_id, type, created_at DESC);
CREATE INDEX IF NOT EXISTS alerts_status_idx ON alerts (organization_id, status);

CREATE TABLE IF NOT EXISTS notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  alert_id uuid REFERENCES alerts(id) ON DELETE CASCADE,
  channel text NOT NULL DEFAULT 'IN_APP',
  title text NOT NULL,
  body text NOT NULL,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS notifications_user_created_idx ON notifications (user_id, created_at DESC);
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS event_code text;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'SENT';
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS provider_message_id text;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS attempts int NOT NULL DEFAULT 0;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS language text;
`;
