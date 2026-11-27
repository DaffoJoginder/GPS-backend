import { TenantPermissions } from './permissions.js';
import type { SystemRoleName } from './rbac.constants.js';
import type { TenantPersona } from './user.constants.js';

const ALL = Object.values(TenantPermissions);

/** RBAC-02 — default permission sets for the six read-only system roles. */
export const SYSTEM_ROLE_PERMISSIONS: Record<SystemRoleName, string[]> = {
  'Org Admin': ALL,
  'School Admin': ALL.filter(
    (code) =>
      code !== TenantPermissions.ROLE_MANAGE && code !== TenantPermissions.ORG_SETTINGS_MANAGE,
  ),
  'Transport Manager': [
    TenantPermissions.SCHOOL_VIEW,
    TenantPermissions.VEHICLE_VIEW,
    TenantPermissions.VEHICLE_MANAGE,
    TenantPermissions.DEVICE_VIEW,
    TenantPermissions.DEVICE_ASSIGN,
    TenantPermissions.STAFF_VIEW,
    TenantPermissions.STAFF_MANAGE,
    TenantPermissions.STOP_VIEW,
    TenantPermissions.STOP_MANAGE,
    TenantPermissions.ROUTE_VIEW,
    TenantPermissions.ROUTE_MANAGE,
    TenantPermissions.TRIP_VIEW,
    TenantPermissions.TRIP_OPERATE,
    TenantPermissions.STUDENT_VIEW,
    TenantPermissions.TRACKING_LIVE,
    TenantPermissions.TRACKING_HISTORY,
    TenantPermissions.ALERT_VIEW,
    TenantPermissions.ALERT_ACKNOWLEDGE,
    TenantPermissions.ALERT_RAISE_SOS,
    TenantPermissions.REPORT_VIEW,
    TenantPermissions.REPORT_EXPORT,
  ],
  Driver: [
    TenantPermissions.STAFF_VIEW,
    TenantPermissions.TRIP_VIEW_OWN,
    TenantPermissions.TRIP_OPERATE,
    TenantPermissions.TRACKING_LIVE_OWN,
    TenantPermissions.ATTENDANCE_MARK,
    TenantPermissions.ALERT_RAISE_SOS,
    TenantPermissions.STUDENT_VIEW,
  ],
  Attendant: [
    TenantPermissions.STAFF_VIEW,
    TenantPermissions.TRIP_VIEW_OWN,
    TenantPermissions.ATTENDANCE_MARK,
    TenantPermissions.STUDENT_VIEW,
    TenantPermissions.ALERT_RAISE_SOS,
  ],
  Parent: [
    TenantPermissions.TRACKING_LIVE,
    TenantPermissions.TRACKING_LIVE_OWN,
    TenantPermissions.TRIP_VIEW_OWN,
    TenantPermissions.ALERT_VIEW,
    TenantPermissions.STUDENT_VIEW,
  ],
};

export const PERSONA_FOR_SYSTEM_ROLE: Record<SystemRoleName, TenantPersona> = {
  'Org Admin': 'OA',
  'School Admin': 'site_admin',
  'Transport Manager': 'TM',
  Driver: 'DR',
  Attendant: 'AT',
  Parent: 'rider',
};
