import type { Scope } from "../../core/authorization/index.js";

export interface Role {
  id: string;
  /** Null for a read-only system role. */
  organization_id: string | null;
  system_key: string | null;
  name: string;
  created_at: Date;
  updated_at: Date;
}

export interface UserRole {
  id: string;
  organization_id: string;
  user_id: string;
  role_id: string;
  scope: Scope;
  valid_from: Date | null;
  valid_until: Date | null;
  created_at: Date;
}

export interface Site {
  id: string;
  organization_id: string;
  name: string;
  code: string;
  status: "ACTIVE" | "INACTIVE";
}

export interface PermissionRow {
  code: string;
  module: string;
  feature_key: string | null;
}

/** A live assignment with what it grants: the input for the actor's permissions. */
export interface LiveGrantRow {
  scope: Scope;
  site_ids: string[];
  permissions: string[];
}

/** An assignment as shown in the users screens. */
export interface AssignmentRow extends UserRole {
  role_name: string;
  system_key: string | null;
  site_ids: string[];
}

/** A validated assignment ready to be written. */
export interface NewAssignment {
  roleId: string;
  scope: Scope;
  siteIds: string[];
  validFrom: Date | null;
  validUntil: Date | null;
}

export interface AssignmentView {
  id: string;
  roleId: string;
  roleName: string;
  systemKey: string | null;
  scope: Scope;
  siteIds: string[];
  validFrom: string | null;
  validUntil: string | null;
  /** False before valid_from or after valid_until: the assignment grants nothing now. */
  active: boolean;
}

export function isLive(
  row: Pick<UserRole, "valid_from" | "valid_until">,
  now = Date.now(),
) {
  return (
    (!row.valid_from || row.valid_from.getTime() <= now) &&
    (!row.valid_until || row.valid_until.getTime() > now)
  );
}

export function toAssignmentView(row: AssignmentRow): AssignmentView {
  return {
    id: row.id,
    roleId: row.role_id,
    roleName: row.role_name,
    systemKey: row.system_key,
    scope: row.scope,
    siteIds: row.site_ids,
    validFrom: row.valid_from?.toISOString() ?? null,
    validUntil: row.valid_until?.toISOString() ?? null,
    active: isLive(row),
  };
}
