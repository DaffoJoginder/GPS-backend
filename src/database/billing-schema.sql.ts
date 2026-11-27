/** Applied at boot (IF NOT EXISTS / ADD COLUMN IF NOT EXISTS). */
export const BILLING_SCHEMA_SQL = `
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'ACTIVE';
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS grace_ends_at date;

CREATE TABLE IF NOT EXISTS invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  subscription_id uuid REFERENCES subscriptions(id) ON DELETE SET NULL,
  number text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'ISSUED',
  kind text NOT NULL DEFAULT 'MANUAL',
  amount_paise integer NOT NULL DEFAULT 0,
  currency text NOT NULL DEFAULT 'INR',
  gstin text,
  hsn text,
  cgst_paise integer NOT NULL DEFAULT 0,
  sgst_paise integer NOT NULL DEFAULT 0,
  igst_paise integer NOT NULL DEFAULT 0,
  pdf_url text,
  provider text,
  provider_event_id text,
  period_start date,
  period_end date,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS invoices_provider_event_uidx
  ON invoices (provider, provider_event_id)
  WHERE provider_event_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS invoices_org_idx ON invoices (organization_id, created_at DESC);
`;
