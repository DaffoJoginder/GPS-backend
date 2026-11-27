/** module.action codes enforced by PermissionsGuard. Mirrors the seed in bus_tracking_schema.sql. */
export const PlatformPermissions = {
  ORG_MANAGE: 'platform.org.manage',
  PLAN_MANAGE: 'platform.plan.manage',
  DEVICE_MANAGE: 'platform.device.manage',
  BILLING_MANAGE: 'platform.billing.manage',
  USER_MANAGE: 'platform.user.manage',
  DASHBOARD_VIEW: 'platform.dashboard.view',
  SUPPORT_IMPERSONATE: 'platform.support.impersonate',
} as const;

export const TenantPermissions = {
  // 03 · Access Control (RBAC)
  USER_VIEW: 'user.view',
  USER_MANAGE: 'user.manage',
  ROLE_VIEW: 'role.view',
  ROLE_MANAGE: 'role.manage',

  // 04 · School Management
  SCHOOL_VIEW: 'school.view',
  SCHOOL_MANAGE: 'school.manage',
  ORG_SETTINGS_MANAGE: 'org_settings.manage',

  // 05 · Fleet Management
  VEHICLE_VIEW: 'vehicle.view',
  VEHICLE_MANAGE: 'vehicle.manage',
  DEVICE_VIEW: 'device.view',
  DEVICE_ASSIGN: 'device.assign',
  STAFF_VIEW: 'staff.view',
  STAFF_MANAGE: 'staff.manage',

  // 06 · Transport: Stops, Routes & Trips
  STOP_VIEW: 'stop.view',
  STOP_MANAGE: 'stop.manage',
  ROUTE_VIEW: 'route.view',
  ROUTE_MANAGE: 'route.manage',
  TRIP_VIEW: 'trip.view',
  /** Driver/attendant: only trips they're assigned to (P2). */
  TRIP_VIEW_OWN: 'trip.view.own',
  TRIP_OPERATE: 'trip.operate',

  // 07 · Student Management
  STUDENT_VIEW: 'student.view',
  STUDENT_MANAGE: 'student.manage',
  STUDENT_IMPORT: 'student.import',
  ATTENDANCE_MARK: 'attendance.mark',

  // 07 · Student Management business rule — "no export without report.export"
  REPORT_EXPORT: 'report.export',

  // 09 · Telemetry & Live Tracking
  TRACKING_LIVE: 'tracking.live',
  /** Driver: only their own vehicle's live state. */
  TRACKING_LIVE_OWN: 'tracking.live.own',
  TRACKING_HISTORY: 'tracking.history',

  // 10 · Alerts
  ALERT_VIEW: 'alert.view',
  ALERT_ACKNOWLEDGE: 'alert.acknowledge',
  ALERT_RAISE_SOS: 'alert.raise_sos',
  ALERT_RULE_MANAGE: 'alert_rule.manage',

  // 11 · Notifications
  NOTIFICATION_SETTINGS_MANAGE: 'notification_settings.manage',

  // 14 · Dashboard & Reports
  REPORT_VIEW: 'report.view',

  // 16 · System Services
  AUDIT_VIEW: 'audit.view',
} as const;

export type PermissionCode =
  | (typeof PlatformPermissions)[keyof typeof PlatformPermissions]
  | (typeof TenantPermissions)[keyof typeof TenantPermissions];
