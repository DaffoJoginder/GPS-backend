/** Module 11 · Notifications. */
export const NOTIFICATION_EVENT_CODES = [
  'TRIP_STARTED',
  'VEHICLE_NEAR_STOP',
  'VEHICLE_AT_STOP',
  'REACHED_SCHOOL',
  'STUDENT_BOARDED',
  'STUDENT_ALIGHTED',
  'ALERT_CRITICAL',
  'ALERT_WARNING',
  'USER_INVITE',
  'OTP',
  'DOC_EXPIRY',
] as const;
export type NotificationEventCode = (typeof NOTIFICATION_EVENT_CODES)[number];

export const NOTIFICATION_CHANNELS = ['PUSH', 'SMS', 'EMAIL', 'IN_APP', 'WHATSAPP'] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

export const DEFAULT_CHANNELS: Record<NotificationEventCode, NotificationChannel[]> = {
  TRIP_STARTED: ['PUSH'],
  VEHICLE_NEAR_STOP: ['PUSH', 'SMS'],
  VEHICLE_AT_STOP: ['PUSH'],
  REACHED_SCHOOL: ['PUSH'],
  STUDENT_BOARDED: ['PUSH'],
  STUDENT_ALIGHTED: ['PUSH'],
  ALERT_CRITICAL: ['PUSH', 'SMS', 'IN_APP'],
  ALERT_WARNING: ['IN_APP', 'PUSH'],
  USER_INVITE: ['EMAIL'],
  OTP: ['SMS'],
  DOC_EXPIRY: ['EMAIL', 'IN_APP'],
};

export const DEFAULT_LANGUAGE = 'en';
export const NOTIFICATION_MAX_RETRIES = 3;
export const NEAR_STOP_DEFAULT_DISTANCE_M = 1000;
