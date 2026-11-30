import type { TenantPermission } from "../../core/authorization/index.js";

export const REPORT_CODES = [
  "TRIP_SUMMARY",
  "ATTENDANCE",
  "DISTANCE",
  "ALERTS",
  "OVERSPEED",
  "DEVICE_HEALTH",
] as const;
export type ReportCode = (typeof REPORT_CODES)[number];

export type ReportFilter =
  "siteId" | "routeId" | "vehicleId" | "type" | "status";
export type ColumnType =
  "text" | "number" | "date" | "datetime" | "boolean" | "code";

export interface ReportColumn {
  key: string;
  type: ColumnType;
}

export interface ReportDefinition {
  code: ReportCode;
  /** Old catalogue code, for reference. */
  legacyCode: string;
  filters: ReportFilter[];
  dateRange: boolean;
  /** Needed on top of report.view (passenger data). */
  requires?: TenantPermission;
  columns: ReportColumn[];
}

/** Longest date range a report (preview or export) may cover. */
export const MAX_REPORT_DAYS = 31;

const c = (key: string, type: ColumnType): ReportColumn => ({ key, type });

/**
 * The reports that make sense with the ported data (old RPT-01/02/03/04/06/
 * 08). Stop-wise delay (RPT-05), idle/halt (RPT-07) and scheduled e-mail
 * delivery (RPT-09) were never implemented in the old code and stay out.
 */
export const REPORTS: readonly ReportDefinition[] = [
  {
    code: "TRIP_SUMMARY",
    legacyCode: "RPT-01",
    filters: ["siteId", "routeId", "vehicleId"],
    dateRange: true,
    columns: [
      c("tripDate", "date"),
      c("siteName", "text"),
      c("routeCode", "text"),
      c("routeName", "text"),
      c("vehicleRegistration", "text"),
      c("driverName", "text"),
      c("status", "code"),
      c("plannedStart", "datetime"),
      c("startedAt", "datetime"),
      c("endedAt", "datetime"),
      c("startDelayMinutes", "number"),
      c("stopsReached", "number"),
      c("stopsTotal", "number"),
    ],
  },
  {
    code: "ATTENDANCE",
    legacyCode: "RPT-06",
    filters: ["siteId", "routeId"],
    dateRange: true,
    requires: "passenger.view",
    columns: [
      c("tripDate", "date"),
      c("routeCode", "text"),
      c("passengerName", "text"),
      c("externalId", "text"),
      c("stopName", "text"),
      c("event", "code"),
      c("markedAt", "datetime"),
    ],
  },
  {
    code: "DISTANCE",
    legacyCode: "RPT-03",
    filters: ["siteId", "vehicleId"],
    dateRange: true,
    columns: [
      c("day", "date"),
      c("vehicleRegistration", "text"),
      c("siteName", "text"),
      c("distanceKm", "number"),
    ],
  },
  {
    code: "ALERTS",
    legacyCode: "RPT-04",
    filters: ["siteId", "vehicleId", "type", "status"],
    dateRange: true,
    columns: [
      c("triggeredAt", "datetime"),
      c("type", "code"),
      c("severity", "code"),
      c("status", "code"),
      c("vehicleRegistration", "text"),
      c("siteName", "text"),
      c("occurrences", "number"),
      c("acknowledgedAt", "datetime"),
      c("resolvedAt", "datetime"),
    ],
  },
  {
    code: "OVERSPEED",
    legacyCode: "RPT-02",
    filters: ["siteId", "vehicleId"],
    dateRange: true,
    columns: [
      c("triggeredAt", "datetime"),
      c("vehicleRegistration", "text"),
      c("siteName", "text"),
      c("routeCode", "text"),
      c("peakSpeedKmph", "number"),
      c("limitKmph", "number"),
      c("status", "code"),
    ],
  },
  {
    code: "DEVICE_HEALTH",
    legacyCode: "RPT-08",
    filters: ["siteId"],
    dateRange: false,
    columns: [
      c("vehicleRegistration", "text"),
      c("siteName", "text"),
      c("imei", "text"),
      c("state", "code"),
      c("lastSeenAt", "datetime"),
      c("batteryPercent", "number"),
      c("externalPower", "boolean"),
      c("gsmSignal", "number"),
      c("openAlerts", "number"),
    ],
  },
];

export function findReport(code: string): ReportDefinition | undefined {
  return REPORTS.find((r) => r.code === code);
}
