/** Applied once at boot. Module 14 · Dashboard & Reports. */
export const REPORTS_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS report_export_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  site_id uuid REFERENCES sites(id) ON DELETE SET NULL,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  report_code text NOT NULL,
  format text NOT NULL,
  filters jsonb NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'PENDING',
  total_rows int NOT NULL DEFAULT 0,
  file_path text,
  download_token text,
  download_expires_at timestamptz,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);
CREATE INDEX IF NOT EXISTS report_export_jobs_org_idx ON report_export_jobs (organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS report_export_jobs_token_idx ON report_export_jobs (download_token);
`;
