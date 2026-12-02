// A route checks a permission, never a role. Which role grants which tenant
// permission lives in the DB (roles, role_permissions); this file is the
// catalogue of codes that exist, plus the defaults the system roles were
// seeded with (migration 014). Adding a code means a new migration that
// inserts it, in the same change.

/** Tenant permission codes, grouped by the module that enforces them. */
export const TENANT_PERMISSION_CATALOGUE = [
  {
    module: "access",
    permissions: ["user.view", "user.manage", "role.view", "role.manage"],
  },
  {
    module: "sites",
    permissions: ["site.view", "site.manage", "org_settings.manage"],
  },
  {
    module: "fleet",
    permissions: [
      "vehicle.view",
      "vehicle.manage",
      "device.view",
      "device.assign",
      "staff.view",
      "staff.manage",
    ],
  },
  {
    module: "transport",
    permissions: [
      "stop.view",
      "stop.manage",
      "route.view",
      "route.manage",
      "trip.view",
      "trip.view.own",
      "trip.operate",
    ],
  },
  {
    module: "passengers",
    permissions: [
      "passenger.view",
      "passenger.manage",
      "passenger.import",
      "attendance.mark",
    ],
  },
  {
    module: "tracking",
    permissions: ["tracking.live", "tracking.live.own", "tracking.history"],
  },
  {
    module: "alerts",
    permissions: [
      "alert.view",
      "alert.acknowledge",
      "alert.raise_sos",
      "alert_rule.manage",
    ],
  },
  { module: "notifications", permissions: ["notification_settings.manage"] },
  { module: "reports", permissions: ["report.view", "report.export"] },
  { module: "system", permissions: ["audit.view"] },
] as const;

export type TenantPermission =
  (typeof TENANT_PERMISSION_CATALOGUE)[number]["permissions"][number];

export const TENANT_PERMISSIONS: readonly TenantPermission[] =
  TENANT_PERMISSION_CATALOGUE.flatMap((group) => group.permissions);

/** Platform (BusTrack staff) permissions; held directly by platform_users.permissions. */
export const PLATFORM_PERMISSIONS = [
  "platform.org.manage",
  "platform.plan.manage",
  "platform.device.manage",
  "platform.billing.manage",
  "platform.user.manage",
  "platform.dashboard.view",
  "platform.support.impersonate",
  /** The cross-organisation audit log: Super Admin only. */
  "platform.audit.view",
] as const;

export type PlatformPermission = (typeof PLATFORM_PERMISSIONS)[number];
export type Permission = TenantPermission | PlatformPermission;

/** Platform staff roles (platform_users.role). */
export const PLATFORM_ROLES = ["SA", "PS", "FINANCE", "OPS"] as const;
export type PlatformRole = (typeof PLATFORM_ROLES)[number];

/**
 * What each platform staff role holds; written to platform_users.permissions
 * whenever a platform user is invited or changes role. Impersonation stays
 * out of every role until it exists (the old endpoint was a stub).
 */
export const PLATFORM_ROLE_PERMISSIONS: Record<
  PlatformRole,
  readonly PlatformPermission[]
> = {
  SA: PLATFORM_PERMISSIONS.filter((p) => p !== "platform.support.impersonate"),
  PS: [
    "platform.org.manage",
    "platform.device.manage",
    "platform.dashboard.view",
  ],
  FINANCE: [
    "platform.billing.manage",
    "platform.plan.manage",
    "platform.dashboard.view",
  ],
  OPS: ["platform.device.manage", "platform.dashboard.view"],
};

export function isPlatformPermission(code: string): code is PlatformPermission {
  return (PLATFORM_PERMISSIONS as readonly string[]).includes(code);
}

export function isTenantPermission(code: string): code is TenantPermission {
  return (TENANT_PERMISSIONS as readonly string[]).includes(code);
}

/** Read-only roles every organisation gets (roles.system_key). */
export const SYSTEM_ROLE_KEYS = [
  "org_admin",
  "site_admin",
  "transport_manager",
  "driver",
  "attendant",
  "parent",
] as const;
export type SystemRoleKey = (typeof SYSTEM_ROLE_KEYS)[number];

/**
 * The persona a user lands in (home screen) — derived from their roles, the
 * first match in SYSTEM_ROLE_KEYS order wins; custom roles only → `staff`.
 */
export const PERSONAS = [
  "org_admin",
  "site_admin",
  "transport_manager",
  "driver",
  "attendant",
  "rider",
  "staff",
] as const;
export type Persona = (typeof PERSONAS)[number];

export const PERSONA_FOR_SYSTEM_ROLE: Record<SystemRoleKey, Persona> = {
  org_admin: "org_admin",
  site_admin: "site_admin",
  transport_manager: "transport_manager",
  driver: "driver",
  attendant: "attendant",
  parent: "rider",
};

const ALL = TENANT_PERMISSIONS;

/**
 * Defaults seeded for each system role (mirrored as literals in migration
 * 014; test/core/authorization checks they still match).
 * Parent gets only `.own` codes: the old grant of org-wide student.view,
 * tracking.live and alert.view let a parent read every student and guardian
 * phone in the organisation (review C3/C4).
 */
export const SYSTEM_ROLE_PERMISSIONS: Record<
  SystemRoleKey,
  readonly TenantPermission[]
> = {
  org_admin: ALL,
  site_admin: ALL.filter(
    (code) => code !== "role.manage" && code !== "org_settings.manage",
  ),
  transport_manager: [
    "site.view",
    "vehicle.view",
    "vehicle.manage",
    "device.view",
    "device.assign",
    "staff.view",
    "staff.manage",
    "stop.view",
    "stop.manage",
    "route.view",
    "route.manage",
    "trip.view",
    "trip.operate",
    "passenger.view",
    "tracking.live",
    "tracking.history",
    "alert.view",
    "alert.acknowledge",
    "alert.raise_sos",
    "report.view",
    "report.export",
  ],
  driver: [
    "staff.view",
    "trip.view.own",
    "trip.operate",
    "tracking.live.own",
    "attendance.mark",
    "alert.raise_sos",
  ],
  // Crew read their own trip's roster through trip.view.own (field API), not
  // the passenger directory: passenger.view would expose every rider and
  // guardian phone in the organisation (migration 053).
  attendant: [
    "staff.view",
    "trip.view.own",
    "attendance.mark",
    "alert.raise_sos",
  ],
  parent: ["trip.view.own", "tracking.live.own"],
};

export const SYSTEM_ROLE_NAMES: Record<SystemRoleKey, string> = {
  org_admin: "Org Admin",
  site_admin: "Site Admin",
  transport_manager: "Transport Manager",
  driver: "Driver",
  attendant: "Attendant",
  parent: "Parent",
};
