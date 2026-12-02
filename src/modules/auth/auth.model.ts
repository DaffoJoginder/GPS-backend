import type { Audience } from "../../core/authorization/index.js";

export const ORG_STATUSES = [
  "TRIAL",
  "ACTIVE",
  "SUSPENDED",
  "CANCELLED",
] as const;
export type OrgStatus = (typeof ORG_STATUSES)[number];

export const USER_STATUSES = ["INVITED", "ACTIVE", "INACTIVE"] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export interface Organization {
  id: string;
  slug: string;
  name: string;
  status: OrgStatus;
  status_reason: string | null;
  industry: string;
  enabled_modules: string[];
  timezone: string;
  contact_email: string | null;
  contact_phone: string | null;
  logo_url: string | null;
  logo_file_id: string | null;
  sms_credits_remaining: number;
  default_settings: unknown;
  created_at: Date;
  updated_at: Date;
}

export interface User {
  id: string;
  organization_id: string;
  name: string;
  email: string | null;
  phone: string | null;
  password_hash: string | null;
  status: UserStatus;
  persona: string;
  token_version: number;
  preferred_language: string;
  invite_token_hash: string | null;
  invite_expires_at: Date | null;
  last_login_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

export interface PlatformUser {
  id: string;
  name: string;
  email: string;
  /** Null until an invited platform user accepts the invite. */
  password_hash: string | null;
  status: UserStatus;
  role: "SA" | "PS" | "FINANCE" | "OPS";
  permissions: string[];
  token_version: number;
  invite_token_hash: string | null;
  invite_expires_at: Date | null;
  last_login_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

export type SessionRevokeReason =
  | "rotated"
  | "logout"
  | "revoked"
  | "reuse_detected"
  | "password_reset"
  | "deactivated"
  | "inactive"
  | "org_suspended";

export interface UserSession {
  id: string;
  user_id: string;
  audience: Audience;
  organization_id: string | null;
  family_id: string;
  refresh_token_hash: string;
  replaced_by_id: string | null;
  is_parent: boolean;
  ip: string | null;
  user_agent: string | null;
  expires_at: Date;
  revoked_at: Date | null;
  revoked_reason: SessionRevokeReason | null;
  last_used_at: Date;
  created_at: Date;
}

export interface OtpCode {
  id: string;
  request_id: string;
  organization_id: string | null;
  user_id: string | null;
  phone: string;
  code_hash: string;
  attempts: number;
  expires_at: Date;
  consumed_at: Date | null;
  created_at: Date;
}

export interface PasswordReset {
  id: string;
  user_id: string;
  audience: Audience;
  organization_id: string | null;
  token_hash: string;
  expires_at: Date;
  consumed_at: Date | null;
  created_at: Date;
}

/** Request details stored on a session (shown in the sessions list). */
export interface ClientInfo {
  ip: string | null;
  userAgent: string | null;
}

export function orgAllowsLogin(org: Pick<Organization, "status"> | undefined) {
  return (
    org !== undefined && (org.status === "ACTIVE" || org.status === "TRIAL")
  );
}
