import { domainEvent, type DomainEvent } from "../../core/events/index.js";
import type { AlertRow } from "./alert.model.js";

type AlertRef = Pick<
  AlertRow,
  | "id"
  | "organization_id"
  | "type"
  | "severity"
  | "site_id"
  | "vehicle_id"
  | "trip_id"
  | "route_id"
>;

function base(alert: AlertRef) {
  return {
    alertId: alert.id,
    alertType: alert.type,
    severity: alert.severity,
    siteId: alert.site_id,
    vehicleId: alert.vehicle_id,
    tripId: alert.trip_id,
    routeId: alert.route_id,
  };
}

export function alertRaised(alert: AlertRow): DomainEvent {
  const at = new Date(alert.triggered_at);
  return domainEvent("alert.raised", {
    orgId: alert.organization_id,
    aggregateId: alert.id,
    occurredAt: at,
    payload: {
      ...base(alert),
      source: alert.source,
      triggeredAt: at.toISOString(),
    },
  });
}

export function alertResolved(
  alert: AlertRef,
  resolution: { at: Date; auto: boolean; by: string | null },
): DomainEvent {
  return domainEvent("alert.resolved", {
    orgId: alert.organization_id,
    aggregateId: alert.id,
    occurredAt: resolution.at,
    payload: {
      ...base(alert),
      resolvedAt: resolution.at.toISOString(),
      auto: resolution.auto,
      resolvedBy: resolution.by,
    },
  });
}
