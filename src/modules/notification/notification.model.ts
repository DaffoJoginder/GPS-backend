export const CHANNELS = ["IN_APP", "PUSH", "SMS", "EMAIL"] as const;
export type Channel = (typeof CHANNELS)[number];
/** Channels the delivery worker sends (the inbox is a row, not a send). */
export type OutboundChannel = Exclude<Channel, "IN_APP">;

export const SEVERITIES = ["INFO", "WARNING", "CRITICAL"] as const;
export type Severity = (typeof SEVERITIES)[number];

export const PUSH_PLATFORMS = ["web", "android", "ios"] as const;
export type PushPlatform = (typeof PUSH_PLATFORMS)[number];

export type DeliveryStatus =
  "PENDING" | "SENDING" | "SENT" | "DELIVERED" | "FAILED" | "SKIPPED";

/** Parameters of an event: ids, numbers and codes only — the reader's UI or template renders them. */
export type NotificationParams = Record<
  string,
  string | number | boolean | null
>;

export interface NotificationRow {
  id: string;
  organization_id: string;
  user_id: string;
  event_code: string;
  severity: Severity;
  params: NotificationParams;
  alert_id: string | null;
  dedupe_key: string;
  read_at: Date | null;
  created_at: Date;
}

export interface NotificationView {
  id: string;
  eventCode: string;
  severity: Severity;
  params: NotificationParams;
  alertId: string | null;
  read: boolean;
  readAt: string | null;
  createdAt: string;
}

export interface DeliveryRow {
  id: string;
  organization_id: string;
  user_id: string;
  alert_id: string | null;
  channel: OutboundChannel;
  event_code: string;
  language: string;
  params: NotificationParams;
  dedupe_key: string;
  status: DeliveryStatus;
  attempts: number;
  max_attempts: number;
  next_attempt_at: Date;
  locked_until: Date | null;
  last_error: string | null;
  provider_message_id: string | null;
  sent_at: Date | null;
  delivered_at: Date | null;
}

export interface TemplateRow {
  id: string;
  organization_id: string | null;
  event_code: string;
  channel: OutboundChannel;
  language: string;
  subject: string | null;
  body: string;
  /** India DLT registration of an SMS template (19 digits); null otherwise. */
  dlt_template_id: string | null;
  updated_at: Date;
}

export function toNotificationView(row: NotificationRow): NotificationView {
  return {
    id: row.id,
    eventCode: row.event_code,
    severity: row.severity,
    params: row.params ?? {},
    alertId: row.alert_id,
    read: row.read_at !== null,
    readAt: row.read_at ? new Date(row.read_at).toISOString() : null,
    createdAt: new Date(row.created_at).toISOString(),
  };
}
