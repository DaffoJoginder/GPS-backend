import type { Actor } from "../authorization/index.js";

/** Security-relevant actions recorded in the audit log (frontend: audit.actions.<code>). */
export const AUDIT_ACTIONS = [
  "AUTH_LOGIN",
  "AUTH_LOGIN_FAILED",
  "AUTH_LOGOUT",
  "USER_INVITED",
  "USER_ACTIVATED",
  "USER_DEACTIVATED",
  "USER_ROLES_CHANGED",
  "USER_UPDATED",
  "USER_INVITE_RESENT",
  "ROLE_CREATED",
  "ROLE_UPDATED",
  "ROLE_DELETED",
  "ORG_STATUS_CHANGED",
  "SUBSCRIPTION_CHANGED",
  "DEVICE_ALLOCATED",
  "DEVICE_RETURNED",
  "DEVICE_INSTALLED",
  "DEVICE_REMOVED",
  "ALERT_ACKNOWLEDGED",
  "ALERT_RESOLVED",
  "INVOICE_ISSUED",
  "INVOICE_PAID",
  "INVOICE_VOIDED",
  "FILE_UPLOADED",
  "REPORT_EXPORT_REQUESTED",
  "REPORT_EXPORT_DOWNLOADED",
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export const AUDIT_ENTITY_TYPES = [
  "user",
  "role",
  "organization",
  "subscription",
  "device",
  "vehicle",
  "alert",
  "invoice",
  "file",
  "report_export",
] as const;
export type AuditEntityType = (typeof AUDIT_ENTITY_TYPES)[number];

export type AuditActorType = "USER" | "PLATFORM_USER" | "SYSTEM";

export interface AuditEntry {
  /** The organisation the action concerns; null for platform-only actions. */
  orgId: string | null;
  actor: { type: AuditActorType; id: string | null };
  action: AuditAction;
  entityType: AuditEntityType;
  entityId?: string | null;
  /** Ids and before/after values; keys that look like secrets are dropped. */
  data?: Record<string, unknown>;
}

/**
 * The port modules record through. The Postgres writer (AuditRepository)
 * is bound to whatever Knex the module's repositories use, so inside a
 * transaction the entry commits or rolls back with the change it records.
 */
export interface AuditLog {
  record(entry: AuditEntry): Promise<void>;
}

/** Who is acting, from the request's actor. */
export function auditActor(actor: Actor): AuditEntry["actor"] {
  return {
    type: actor.audience === "platform" ? "PLATFORM_USER" : "USER",
    id: actor.userId,
  };
}

/** Records nothing (scripts, unit tests). */
export const NO_AUDIT: AuditLog = { record: async () => undefined };

const SECRET_KEY =
  /pass(word)?|secret|token|hash|otp|cookie|authorization|api[_-]?key/i;

/** Drops secret-looking keys at any depth and caps strings, so an entry can't leak credentials. */
export function sanitizeAuditData(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") return value.slice(0, 500);
  if (typeof value !== "object") return value;
  if (depth > 4) return null;
  if (Array.isArray(value)) {
    return value.slice(0, 50).map((v) => sanitizeAuditData(v, depth + 1));
  }
  if (value instanceof Date) return value.toISOString();
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(value)) {
    if (SECRET_KEY.test(key)) continue;
    out[key] = sanitizeAuditData(v, depth + 1);
  }
  return out;
}
