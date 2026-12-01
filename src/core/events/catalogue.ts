/**
 * The domain-event catalogue: every event type a module may publish, its
 * payload and its version. Payloads are JSON (ids and ISO timestamps, never
 * display text or personal data) and are stored as-is in `domain_events`.
 *
 * Versioning: a payload change that a subscriber could misread (a field
 * renamed, removed or re-typed) bumps the type's version; adding an optional
 * field does not. Subscribers check `event.version` and skip (or adapt)
 * versions they don't know.
 */

/** Fields every trip event carries. */
export interface TripEventBase {
  tripId: string;
  routeId: string;
  siteId: string;
  vehicleId: string | null;
  /** The trip's service date (YYYY-MM-DD, site-local). */
  tripDate: string;
}

export interface TripStartedPayload extends TripEventBase {
  startedAt: string;
  /** Who started it: a user through the API. */
  startedBy: string | null;
}

export interface TripEndedPayload extends TripEventBase {
  endedAt: string;
  /** True when the scheduler completed an overdue trip. */
  auto: boolean;
  endedBy: string | null;
}

export interface TripCancelledPayload extends TripEventBase {
  cancelledAt: string;
  cancelledBy: string | null;
  reason: string | null;
}

export interface TripMissedPayload extends TripEventBase {
  plannedStart: string;
  markedAt: string;
}

export interface TripStopPayload extends TripEventBase {
  /** The trip_stop_events row. */
  tripStopId: string;
  stopId: string;
  sequence: number;
  scheduledAt: string;
  delaySeconds: number | null;
}

export interface TripStopArrivedPayload extends TripStopPayload {
  arrivedAt: string;
}

export interface TripStopDepartedPayload extends TripStopPayload {
  departedAt: string;
}

export interface AlertEventBase {
  alertId: string;
  alertType: string;
  severity: string;
  siteId: string | null;
  vehicleId: string;
  tripId: string | null;
  routeId: string | null;
}

export interface AlertRaisedPayload extends AlertEventBase {
  source: string;
  triggeredAt: string;
}

export interface AlertResolvedPayload extends AlertEventBase {
  resolvedAt: string;
  /** True when the condition cleared on its own (power back, device online). */
  auto: boolean;
  resolvedBy: string | null;
}

/** Event type → payload. */
export interface DomainEventPayloads {
  "trip.started": TripStartedPayload;
  "trip.ended": TripEndedPayload;
  "trip.cancelled": TripCancelledPayload;
  "trip.missed": TripMissedPayload;
  "trip.stop.arrived": TripStopArrivedPayload;
  "trip.stop.departed": TripStopDepartedPayload;
  "alert.raised": AlertRaisedPayload;
  "alert.resolved": AlertResolvedPayload;
}

export type DomainEventType = keyof DomainEventPayloads;

/** Current payload version per type (bump on a breaking payload change). */
export const DOMAIN_EVENT_VERSIONS: Record<DomainEventType, number> = {
  "trip.started": 1,
  "trip.ended": 1,
  "trip.cancelled": 1,
  "trip.missed": 1,
  "trip.stop.arrived": 1,
  "trip.stop.departed": 1,
  "alert.raised": 1,
  "alert.resolved": 1,
};

export const DOMAIN_EVENT_TYPES = Object.keys(
  DOMAIN_EVENT_VERSIONS,
) as DomainEventType[];

/** The aggregate an event type belongs to (the row it is about). */
export function aggregateTypeOf(type: DomainEventType): "trip" | "alert" {
  return type.startsWith("alert.") ? "alert" : "trip";
}

/** An event about to be published (not stored yet). */
export interface DomainEvent<T extends DomainEventType = DomainEventType> {
  type: T;
  version: number;
  orgId: string;
  aggregateType: string;
  aggregateId: string;
  occurredAt: Date;
  payload: DomainEventPayloads[T];
}

/** An event as subscribers receive it. */
export interface StoredDomainEvent<
  T extends DomainEventType = DomainEventType,
> extends DomainEvent<T> {
  id: string;
  createdAt: Date;
}

/** Builds an event of the catalogue with its current version and aggregate. */
export function domainEvent<T extends DomainEventType>(
  type: T,
  fields: {
    orgId: string;
    aggregateId: string;
    occurredAt: Date;
    payload: DomainEventPayloads[T];
  },
): DomainEvent<T> {
  return {
    type,
    version: DOMAIN_EVENT_VERSIONS[type],
    orgId: fields.orgId,
    aggregateType: aggregateTypeOf(type),
    aggregateId: fields.aggregateId,
    occurredAt: fields.occurredAt,
    payload: fields.payload,
  };
}
