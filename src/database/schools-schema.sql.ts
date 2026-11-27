/** Applied once at boot (IF NOT EXISTS / ADD COLUMN). Module 04 · School Management. */
export const SCHOOLS_SCHEMA_SQL = `
ALTER TABLE sites ADD COLUMN IF NOT EXISTS contacts jsonb;
ALTER TABLE sites ADD COLUMN IF NOT EXISTS settings jsonb;
ALTER TABLE sites ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
ALTER TABLE sites ADD COLUMN IF NOT EXISTS vehicles int NOT NULL DEFAULT 0;
ALTER TABLE sites ADD COLUMN IF NOT EXISTS routes int NOT NULL DEFAULT 0;
ALTER TABLE sites ADD COLUMN IF NOT EXISTS passengers int NOT NULL DEFAULT 0;

ALTER TABLE organizations ADD COLUMN IF NOT EXISTS default_settings jsonb;

CREATE TABLE IF NOT EXISTS site_holidays (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  date date NOT NULL,
  name text NOT NULL DEFAULT '',
  suspends_transport boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS site_holidays_site_date_uidx ON site_holidays (site_id, date);
`;
