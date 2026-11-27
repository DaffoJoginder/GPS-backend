/** Module 10 · Alerts. TRIP_MISSED/TRIP_LATE land in the alert_type enum in S8 (schema note). */
export const ALERT_TYPES = [
  'OVERSPEED',
  'SOS',
  'DEVICE_OFFLINE',
  'POWER_CUT',
  'LOW_BATTERY',
  'TAMPER',
  'GEOFENCE_ENTER',
  'GEOFENCE_EXIT',
  'ROUTE_DEVIATION',
  'IDLE',
] as const;
export type AlertType = (typeof ALERT_TYPES)[number];

export const ALERT_SEVERITIES = ['INFO', 'WARNING', 'CRITICAL'] as const;
export type AlertSeverity = (typeof ALERT_SEVERITIES)[number];

export const DEFAULT_SEVERITY: Record<AlertType, AlertSeverity> = {
  OVERSPEED: 'WARNING',
  SOS: 'CRITICAL',
  DEVICE_OFFLINE: 'WARNING',
  POWER_CUT: 'CRITICAL',
  LOW_BATTERY: 'INFO',
  TAMPER: 'CRITICAL',
  GEOFENCE_ENTER: 'INFO',
  GEOFENCE_EXIT: 'INFO',
  ROUTE_DEVIATION: 'WARNING',
  IDLE: 'INFO',
};

/** Parents never receive these regardless of a rule's notify_parents flag. */
export const NEVER_NOTIFY_PARENTS: ReadonlySet<AlertType> = new Set([
  'DEVICE_OFFLINE',
  'POWER_CUT',
  'LOW_BATTERY',
  'TAMPER',
]);

export const DEFAULT_COOLDOWN_SECONDS = 300;
export const DEFAULT_OVERSPEED_LIMIT_KMPH = 40;
export const OVERSPEED_MIN_DURATION_SECONDS = 15;
