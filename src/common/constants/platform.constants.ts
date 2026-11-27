/** Module 02 · Platform Administration — slug, device and org-status rules. */

export const ORG_SLUG_PATTERN = /^[a-z0-9-]{3,30}$/;
/** www/api/app/admin/ws are blocked so they stay free for platform infrastructure. */
export const RESERVED_ORG_SLUGS = new Set(['www', 'api', 'app', 'admin', 'ws']);

export const DEVICE_IMEI_PATTERN = /^\d{15}$/;

export const DEVICE_STATUSES = ['IN_STOCK', 'ALLOCATED', 'INSTALLED', 'FAULTY', 'RETIRED'] as const;
export type DeviceStatus = (typeof DEVICE_STATUSES)[number];

/** IN_STOCK → ALLOCATED → INSTALLED → FAULTY/RETIRED, plus the reverse paths PLT-07 needs. */
export const DEVICE_STATUS_TRANSITIONS: Record<DeviceStatus, DeviceStatus[]> = {
  IN_STOCK: ['ALLOCATED', 'RETIRED'],
  ALLOCATED: ['INSTALLED', 'IN_STOCK', 'RETIRED'],
  INSTALLED: ['FAULTY', 'ALLOCATED'],
  FAULTY: ['RETIRED', 'IN_STOCK'],
  RETIRED: [],
};

export const ORG_STATUSES = ['TRIAL', 'ACTIVE', 'SUSPENDED', 'CANCELLED'] as const;
export type OrgStatus = (typeof ORG_STATUSES)[number];

export const ORG_STATUS_ACTIONS = ['ACTIVATE', 'SUSPEND', 'REACTIVATE', 'CANCEL'] as const;
export type OrgStatusAction = (typeof ORG_STATUS_ACTIONS)[number];

export const ORG_STATUS_TRANSITIONS: Record<OrgStatusAction, { from: OrgStatus[]; to: OrgStatus }> = {
  ACTIVATE: { from: ['TRIAL'], to: 'ACTIVE' },
  SUSPEND: { from: ['ACTIVE', 'TRIAL'], to: 'SUSPENDED' },
  REACTIVATE: { from: ['SUSPENDED'], to: 'ACTIVE' },
  CANCEL: { from: ['TRIAL', 'ACTIVE', 'SUSPENDED'], to: 'CANCELLED' },
};

/** Default when `ORG_CANCELLATION_RETENTION_DAYS` is omitted from env. */
export const ORG_CANCELLATION_RETENTION_DAYS = 90;

export const SUBSCRIPTION_CYCLES = ['MONTHLY', 'ANNUAL'] as const;
export type SubscriptionCycle = (typeof SUBSCRIPTION_CYCLES)[number];

export const PLATFORM_USER_ROLES = ['SA', 'PS', 'FINANCE', 'OPS'] as const;
export type PlatformUserRole = (typeof PLATFORM_USER_ROLES)[number];

/**
 * Tracker protocols the GPS gateway decodes. Must match the gateway's
 * `DeviceProtocol`. The gateway picks the decoder by TCP port (GT06N 5023,
 * Zhongxun 5024, G17 5026); this value records which one a device uses.
 */
export const DEVICE_PROTOCOLS = ['GT06N', 'ZHONGXUN', 'G17'] as const;
export type DeviceProtocol = (typeof DEVICE_PROTOCOLS)[number];

/** Support impersonation is time-boxed (P2). */
export const IMPERSONATION_MAX_MINUTES = 60;
export const IMPERSONATION_DEFAULT_MINUTES = 30;
