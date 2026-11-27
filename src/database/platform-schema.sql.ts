/** Applied at boot (IF NOT EXISTS / ADD COLUMN IF NOT EXISTS). */
export const PLATFORM_SCHEMA_SQL = `
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS contact_email text;
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS contact_phone text;
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS status_reason text;

ALTER TABLE platform_users ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'SA';

CREATE TABLE IF NOT EXISTS plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  limits jsonb NOT NULL,
  feature_keys text[] NOT NULL DEFAULT '{}',
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  plan_id uuid NOT NULL REFERENCES plans(id),
  cycle text NOT NULL,
  kind text NOT NULL DEFAULT 'TRIAL',
  start_date date NOT NULL,
  end_date date,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS subscriptions_org_idx ON subscriptions (organization_id, created_at DESC);

CREATE TABLE IF NOT EXISTS devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  imei text NOT NULL UNIQUE,
  sim_number text,
  protocol text NOT NULL,
  model text NOT NULL,
  status text NOT NULL DEFAULT 'IN_STOCK',
  organization_id uuid REFERENCES organizations(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS devices_org_idx ON devices (organization_id);
CREATE INDEX IF NOT EXISTS devices_status_idx ON devices (status);
`;
