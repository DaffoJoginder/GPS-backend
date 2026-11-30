import { domainEvent, type DomainEvent } from "../../core/events/index.js";
import type { Trip } from "./transport.model.js";

/** Trip fields every trip event carries. */
function base(trip: Trip) {
  return {
    tripId: trip.id,
    routeId: trip.route_id,
    siteId: trip.site_id,
    vehicleId: trip.vehicle_id,
    tripDate: trip.trip_date,
  };
}

const iso = (value: Date | null | undefined, fallback: Date) =>
  (value ?? fallback).toISOString();

export function tripStarted(trip: Trip, by: string | null): DomainEvent {
  const at = trip.started_at ?? new Date();
  return domainEvent("trip.started", {
    orgId: trip.organization_id,
    aggregateId: trip.id,
    occurredAt: at,
    payload: { ...base(trip), startedAt: at.toISOString(), startedBy: by },
  });
}

export function tripEnded(
  trip: Trip,
  by: string | null,
  auto: boolean,
): DomainEvent {
  const at = trip.ended_at ?? new Date();
  return domainEvent("trip.ended", {
    orgId: trip.organization_id,
    aggregateId: trip.id,
    occurredAt: at,
    payload: { ...base(trip), endedAt: at.toISOString(), auto, endedBy: by },
  });
}

export function tripCancelled(trip: Trip, by: string | null): DomainEvent {
  const at = trip.ended_at ?? new Date();
  return domainEvent("trip.cancelled", {
    orgId: trip.organization_id,
    aggregateId: trip.id,
    occurredAt: at,
    payload: {
      ...base(trip),
      cancelledAt: at.toISOString(),
      cancelledBy: by,
      reason: trip.cancel_reason,
    },
  });
}

export function tripMissed(trip: Trip, now: Date): DomainEvent {
  return domainEvent("trip.missed", {
    orgId: trip.organization_id,
    aggregateId: trip.id,
    occurredAt: now,
    payload: {
      ...base(trip),
      plannedStart: iso(trip.planned_start, now),
      markedAt: now.toISOString(),
    },
  });
}
