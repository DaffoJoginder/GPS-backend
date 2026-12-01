import type { Channel, Severity } from "../notification/index.js";

export const ALERT_TYPES = [
  "OVERSPEED",
  "SOS",
  "DEVICE_OFFLINE",
  "POWER_CUT",
  "LOW_BATTERY",
  "TAMPER",
  "GEOFENCE_ENTER",
  "GEOFENCE_EXIT",
] as const;
export type AlertType = (typeof ALERT_TYPES)[number];

export const ALERT_STATUSES = ["OPEN", "ACKNOWLEDGED", "RESOLVED"] as const;
export type AlertStatus = (typeof ALERT_STATUSES)[number];

export type AlertSource = "DEVICE" | "TELEMETRY" | "FIELD" | "SYSTEM";

/** What the engine does for a type when no rule says otherwise, and what a rule may set. */
export interface TypeDefaults {
  severity: Severity;
  /** SOS is always CRITICAL. */
  severityFixed: boolean;
  threshold: number | null;
  thresholdUnit: "kmph" | "percent" | null;
  thresholdMin: number | null;
  thresholdMax: number | null;
  durationSeconds: number | null;
  durationApplies: boolean;
  durationMin: number | null;
  durationMax: number | null;
  cooldownSeconds: number;
  channels: Channel[];
  notifyGuardians: boolean;
  /** Device-health alerts never go to guardians (old NEVER_NOTIFY_PARENTS). */
  guardiansAllowed: boolean;
}

const base = {
  severityFixed: false,
  threshold: null,
  thresholdUnit: null,
  thresholdMin: null,
  thresholdMax: null,
  durationSeconds: null,
  durationApplies: false,
  durationMin: null,
  durationMax: null,
  cooldownSeconds: 300,
  notifyGuardians: false,
} as const;

export const TYPE_DEFAULTS: Record<AlertType, TypeDefaults> = {
  OVERSPEED: {
    ...base,
    severity: "WARNING",
    // null: the site's overspeed limit setting (Phase 3)
    thresholdUnit: "kmph",
    thresholdMin: 10,
    thresholdMax: 200,
    durationSeconds: 15,
    durationApplies: true,
    durationMin: 0,
    durationMax: 600,
    channels: ["IN_APP", "PUSH"],
    guardiansAllowed: true,
  },
  SOS: {
    ...base,
    severity: "CRITICAL",
    severityFixed: true,
    cooldownSeconds: 0,
    channels: ["IN_APP", "PUSH", "SMS"],
    guardiansAllowed: true,
  },
  DEVICE_OFFLINE: {
    ...base,
    severity: "WARNING",
    durationSeconds: 900,
    durationApplies: true,
    durationMin: 120,
    durationMax: 86_400,
    channels: ["IN_APP"],
    guardiansAllowed: false,
  },
  POWER_CUT: {
    ...base,
    severity: "CRITICAL",
    channels: ["IN_APP", "PUSH", "SMS"],
    guardiansAllowed: false,
  },
  LOW_BATTERY: {
    ...base,
    severity: "INFO",
    threshold: 20,
    thresholdUnit: "percent",
    thresholdMin: 1,
    thresholdMax: 90,
    channels: ["IN_APP"],
    guardiansAllowed: false,
  },
  TAMPER: {
    ...base,
    severity: "CRITICAL",
    channels: ["IN_APP", "PUSH"],
    guardiansAllowed: false,
  },
  GEOFENCE_ENTER: {
    ...base,
    severity: "INFO",
    channels: ["IN_APP"],
    guardiansAllowed: true,
  },
  GEOFENCE_EXIT: {
    ...base,
    severity: "INFO",
    channels: ["IN_APP"],
    guardiansAllowed: true,
  },
};

/**
 * Tracker alarm codes (gps.alarm.v1 `alarmCode`) → alert type, per protocol
 * (the same number means different things on different devices). Ported
 * from the old device-alarm.util.ts. Overspeed codes are deliberately not
 * mapped (the engine raises OVERSPEED from speed with the site's limit),
 * nor ACC on/off.
 */
const GT06N: Readonly<Record<number, AlertType>> = {
  0x01: "SOS",
  0x02: "POWER_CUT",
  0x03: "TAMPER",
  0x04: "GEOFENCE_ENTER",
  0x05: "GEOFENCE_EXIT",
  0x0e: "TAMPER",
};
const G17: Readonly<Record<number, AlertType>> = {
  0x01: "SOS",
  0x02: "POWER_CUT",
  0x03: "TAMPER",
  0x04: "GEOFENCE_ENTER",
  0x05: "GEOFENCE_EXIT",
  0x09: "TAMPER",
  0x0e: "LOW_BATTERY",
};
const ZHONGXUN: Readonly<Record<number, AlertType>> = {
  0x01: "TAMPER",
  0x10: "LOW_BATTERY",
  0x81: "LOW_BATTERY",
  0x94: "TAMPER",
  0x99: "SOS",
};
const BY_PROTOCOL: Readonly<
  Record<string, Readonly<Record<number, AlertType>>>
> = { GT06N, G17, ZHONGXUN };

export function mapDeviceAlarm(
  protocol: string | null | undefined,
  alarmCode: number,
): AlertType | null {
  const table = BY_PROTOCOL[(protocol ?? "GT06N").toUpperCase()];
  return table?.[alarmCode] ?? null;
}
