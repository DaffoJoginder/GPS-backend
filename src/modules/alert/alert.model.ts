import type { Channel, Severity } from "../notification/index.js";
import type { AlertSource, AlertStatus, AlertType } from "./alert-types.js";

export interface AlertRow {
  id: string;
  organization_id: string;
  site_id: string | null;
  vehicle_id: string;
  trip_id: string | null;
  route_id: string | null;
  type: AlertType;
  severity: Severity;
  status: AlertStatus;
  source: AlertSource;
  dedupe_key: string;
  device_alarm_id: string | null;
  raised_by: string | null;
  lat: number | null;
  lng: number | null;
  data: Record<string, unknown>;
  occurrences: number;
  triggered_at: Date;
  last_occurred_at: Date;
  created_at: Date;
  acknowledged_at: Date | null;
  acknowledged_by: string | null;
  ack_note: string | null;
  resolved_at: Date | null;
  resolved_by: string | null;
  resolution_note: string | null;
  auto_resolved: boolean;
}

/** An alert row with the names the list shows. */
export interface AlertListRow extends AlertRow {
  registration_number: string;
  site_name: string | null;
  route_code: string | null;
  acknowledged_by_name: string | null;
  resolved_by_name: string | null;
  raised_by_name: string | null;
}

export interface AlertView {
  id: string;
  type: AlertType;
  severity: Severity;
  status: AlertStatus;
  source: AlertSource;
  siteId: string | null;
  siteName: string | null;
  vehicleId: string;
  registrationNumber: string;
  tripId: string | null;
  routeId: string | null;
  routeCode: string | null;
  lat: number | null;
  lng: number | null;
  data: Record<string, unknown>;
  occurrences: number;
  triggeredAt: string;
  lastOccurredAt: string;
  createdAt: string;
  acknowledgedAt: string | null;
  acknowledgedBy: { id: string; name: string } | null;
  ackNote: string | null;
  resolvedAt: string | null;
  resolvedBy: { id: string; name: string } | null;
  resolutionNote: string | null;
  autoResolved: boolean;
  raisedBy: { id: string; name: string } | null;
}

export interface AlertRuleRow {
  id: string;
  organization_id: string;
  site_id: string | null;
  type: AlertType;
  enabled: boolean;
  threshold: number | null;
  duration_seconds: number | null;
  cooldown_seconds: number;
  severity: Severity | null;
  channels: Channel[];
  notify_guardians: boolean;
  updated_by: string | null;
  created_at: Date;
  updated_at: Date;
}

export interface AlertRuleView {
  id: string;
  siteId: string | null;
  siteName: string | null;
  type: AlertType;
  enabled: boolean;
  threshold: number | null;
  durationSeconds: number | null;
  cooldownSeconds: number;
  severity: Severity | null;
  channels: Channel[];
  notifyGuardians: boolean;
  updatedAt: string;
}

const iso = (d: Date | string | null) =>
  d === null ? null : new Date(d).toISOString();
const person = (id: string | null, name: string | null) =>
  id ? { id, name: name ?? "" } : null;

export function toAlertView(row: AlertListRow): AlertView {
  return {
    id: row.id,
    type: row.type,
    severity: row.severity,
    status: row.status,
    source: row.source,
    siteId: row.site_id,
    siteName: row.site_name,
    vehicleId: row.vehicle_id,
    registrationNumber: row.registration_number,
    tripId: row.trip_id,
    routeId: row.route_id,
    routeCode: row.route_code,
    lat: row.lat,
    lng: row.lng,
    data: row.data ?? {},
    occurrences: row.occurrences,
    triggeredAt: iso(row.triggered_at)!,
    lastOccurredAt: iso(row.last_occurred_at)!,
    createdAt: iso(row.created_at)!,
    acknowledgedAt: iso(row.acknowledged_at),
    acknowledgedBy: person(row.acknowledged_by, row.acknowledged_by_name),
    ackNote: row.ack_note,
    resolvedAt: iso(row.resolved_at),
    resolvedBy: person(row.resolved_by, row.resolved_by_name),
    resolutionNote: row.resolution_note,
    autoResolved: row.auto_resolved,
    raisedBy: person(row.raised_by, row.raised_by_name),
  };
}

export function toRuleView(
  row: AlertRuleRow & { site_name?: string | null },
): AlertRuleView {
  return {
    id: row.id,
    siteId: row.site_id,
    siteName: row.site_name ?? null,
    type: row.type,
    enabled: row.enabled,
    threshold: row.threshold,
    durationSeconds: row.duration_seconds,
    cooldownSeconds: row.cooldown_seconds,
    severity: row.severity,
    channels: row.channels,
    notifyGuardians: row.notify_guardians,
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}
