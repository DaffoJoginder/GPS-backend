/** Applied once at boot. Module 11 · Notifications. */
export const NOTIFICATIONS_SCHEMA_SQL = `
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS sms_credits_remaining int NOT NULL DEFAULT 5000;
ALTER TABLE users ADD COLUMN IF NOT EXISTS preferred_language text NOT NULL DEFAULT 'en';

ALTER TABLE notifications ADD COLUMN IF NOT EXISTS event_code text;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'SENT';
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS provider_message_id text;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS attempts int NOT NULL DEFAULT 0;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS language text;
CREATE INDEX IF NOT EXISTS notifications_provider_msg_idx ON notifications (provider_message_id);

CREATE TABLE IF NOT EXISTS notification_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid REFERENCES organizations(id) ON DELETE CASCADE,
  event_code text NOT NULL,
  channel text NOT NULL,
  language text NOT NULL,
  body text NOT NULL,
  dlt_template_id text,
  is_system boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS notification_templates_system_uidx
  ON notification_templates (event_code, channel, language) WHERE organization_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS notification_templates_tenant_uidx
  ON notification_templates (organization_id, event_code, channel, language) WHERE organization_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS user_push_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token text NOT NULL,
  platform text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS user_push_tokens_token_uidx ON user_push_tokens (token);

CREATE TABLE IF NOT EXISTS notification_preferences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  events jsonb NOT NULL DEFAULT '[]',
  near_stop_distance_meters int NOT NULL DEFAULT 1000,
  updated_at timestamptz NOT NULL DEFAULT now()
);
`;
