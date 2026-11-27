/** Module 03 · Access Control (RBAC). */

/**
 * organization_id NULL — read-only, tenants clone them to customize.
 * School tenants use all six. Shuttle: Org Admin, School Admin (Site Admin),
 * Transport Manager, Driver, optional Attendant, Parent (Rider).
 * Fleet: Org Admin, Transport Manager (Dispatcher), Driver.
 */
export const SYSTEM_ROLES = [
  'Org Admin',
  'School Admin',
  'Transport Manager',
  'Driver',
  'Attendant',
  'Parent',
] as const;
export type SystemRoleName = (typeof SYSTEM_ROLES)[number];

export const ROLE_SCOPES = ['ORG', 'SCHOOL'] as const;
export type RoleScope = (typeof ROLE_SCOPES)[number];

export const USER_STATUS_ACTIONS = ['ACTIVATE', 'DEACTIVATE'] as const;
export type UserStatusAction = (typeof USER_STATUS_ACTIONS)[number];

/** Redis key for the cached effective-permission set built per user (S2). */
export const abilityCacheKey = (userId: string) => `ability:${userId}`;
