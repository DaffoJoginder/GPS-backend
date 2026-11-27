import type { IndustryModule } from './industry.constants.js';
import { TenantPermissions } from './permissions.js';

/** RBAC-01 — seeded catalogue. `featureKey` is null unless the code is plan-gated (RBAC-08). */
export interface PermissionCatalogueEntry {
  code: string;
  module: string;
  label: string;
  featureKey: string | null;
  /** When set, the permission is stripped unless the org has this industry module. */
  industryModule?: IndustryModule | null;
}

export const PERMISSION_CATALOGUE: PermissionCatalogueEntry[] = [
  { code: TenantPermissions.USER_VIEW, module: 'access', label: 'View users', featureKey: null },
  { code: TenantPermissions.USER_MANAGE, module: 'access', label: 'Manage users', featureKey: null },
  { code: TenantPermissions.ROLE_VIEW, module: 'access', label: 'View roles', featureKey: null },
  { code: TenantPermissions.ROLE_MANAGE, module: 'access', label: 'Manage roles', featureKey: null },

  { code: TenantPermissions.SCHOOL_VIEW, module: 'schools', label: 'View schools', featureKey: null },
  { code: TenantPermissions.SCHOOL_MANAGE, module: 'schools', label: 'Manage schools', featureKey: null },
  { code: TenantPermissions.ORG_SETTINGS_MANAGE, module: 'schools', label: 'Manage organization settings', featureKey: null },

  { code: TenantPermissions.VEHICLE_VIEW, module: 'fleet', label: 'View vehicles', featureKey: null },
  { code: TenantPermissions.VEHICLE_MANAGE, module: 'fleet', label: 'Manage vehicles', featureKey: null },
  { code: TenantPermissions.DEVICE_VIEW, module: 'fleet', label: 'View devices', featureKey: null },
  { code: TenantPermissions.DEVICE_ASSIGN, module: 'fleet', label: 'Assign devices', featureKey: null },
  { code: TenantPermissions.STAFF_VIEW, module: 'fleet', label: 'View staff', featureKey: null },
  { code: TenantPermissions.STAFF_MANAGE, module: 'fleet', label: 'Manage staff', featureKey: null },

  { code: TenantPermissions.STOP_VIEW, module: 'transport', label: 'View stops', featureKey: null },
  { code: TenantPermissions.STOP_MANAGE, module: 'transport', label: 'Manage stops', featureKey: null },
  { code: TenantPermissions.ROUTE_VIEW, module: 'transport', label: 'View routes', featureKey: null },
  { code: TenantPermissions.ROUTE_MANAGE, module: 'transport', label: 'Manage routes', featureKey: null },
  { code: TenantPermissions.TRIP_VIEW, module: 'transport', label: 'View trips', featureKey: null },
  { code: TenantPermissions.TRIP_VIEW_OWN, module: 'transport', label: 'View own trips', featureKey: null },
  { code: TenantPermissions.TRIP_OPERATE, module: 'transport', label: 'Operate trips', featureKey: null },

  { code: TenantPermissions.STUDENT_VIEW, module: 'students', label: 'View students', featureKey: null, industryModule: 'passengers' },
  { code: TenantPermissions.STUDENT_MANAGE, module: 'students', label: 'Manage students', featureKey: null, industryModule: 'passengers' },
  { code: TenantPermissions.STUDENT_IMPORT, module: 'students', label: 'Import students', featureKey: null, industryModule: 'passengers' },
  { code: TenantPermissions.ATTENDANCE_MARK, module: 'students', label: 'Mark attendance', featureKey: 'ATTENDANCE', industryModule: 'passengers' },
  { code: TenantPermissions.REPORT_EXPORT, module: 'students', label: 'Export reports', featureKey: null },

  { code: TenantPermissions.TRACKING_LIVE, module: 'telemetry', label: 'View live tracking', featureKey: 'LIVE_TRACKING' },
  { code: TenantPermissions.TRACKING_LIVE_OWN, module: 'telemetry', label: 'View own live tracking', featureKey: 'LIVE_TRACKING' },
  { code: TenantPermissions.TRACKING_HISTORY, module: 'telemetry', label: 'View tracking history', featureKey: 'LIVE_TRACKING' },

  { code: TenantPermissions.ALERT_VIEW, module: 'alerts', label: 'View alerts', featureKey: 'ALERTS' },
  { code: TenantPermissions.ALERT_ACKNOWLEDGE, module: 'alerts', label: 'Acknowledge alerts', featureKey: 'ALERTS' },
  { code: TenantPermissions.ALERT_RAISE_SOS, module: 'alerts', label: 'Raise SOS', featureKey: 'ALERTS' },
  { code: TenantPermissions.ALERT_RULE_MANAGE, module: 'alerts', label: 'Manage alert rules', featureKey: 'ALERTS' },

  { code: TenantPermissions.NOTIFICATION_SETTINGS_MANAGE, module: 'notifications', label: 'Manage notification settings', featureKey: null },
  { code: TenantPermissions.REPORT_VIEW, module: 'reports', label: 'View reports', featureKey: null },
  { code: TenantPermissions.AUDIT_VIEW, module: 'system', label: 'View audit logs', featureKey: null },
];
