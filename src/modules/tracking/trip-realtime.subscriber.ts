import type {
  EventSubscriber,
  StoredDomainEvent,
} from "../../core/events/index.js";
import type { RealtimePublisher } from "../../core/realtime/index.js";

const TRIP_EVENTS = [
  "trip.started",
  "trip.ended",
  "trip.cancelled",
  "trip.missed",
  "trip.stop.arrived",
  "trip.stop.departed",
] as const;
type TripEventType = (typeof TRIP_EVENTS)[number];

/** Older events aren't news any more: clients re-read trip state when they (re)connect. */
export const TRIP_REALTIME_MAX_AGE_SECONDS = 600;

/**
 * Domain-event subscriber that pushes trip lifecycle and stop events to the
 * live rooms the tracking module already authorises (`org:`, `site:`,
 * `route:`, `vehicle:`; see tracking-access.ts — parents only reach their
 * child's route/vehicle room while its trip runs). The socket event's type
 * is the domain event type, and its data the payload plus `eventId` and
 * `occurredAt`.
 *
 * Idempotency: a redelivery pushes the same `eventId` again, which clients
 * can drop; the push itself changes no state. A failed publish (Valkey
 * down) throws, so the dispatcher retries with backoff; events older than
 * TRIP_REALTIME_MAX_AGE_SECONDS are completed without a push.
 */
export function createTripRealtimeSubscriber(
  publisher: RealtimePublisher,
  now: () => Date = () => new Date(),
): EventSubscriber<TripEventType> {
  return {
    name: "tracking.trip-realtime",
    eventTypes: TRIP_EVENTS,
    async handle(event: StoredDomainEvent<TripEventType>) {
      const age = now().getTime() - event.occurredAt.getTime();
      if (age > TRIP_REALTIME_MAX_AGE_SECONDS * 1000) return;
      const p = event.payload;
      const rooms = [
        `org:${event.orgId}`,
        `site:${p.siteId}`,
        `route:${p.routeId}`,
      ];
      if (p.vehicleId) rooms.push(`vehicle:${p.vehicleId}`);
      await publisher.publish({
        type: event.type,
        orgId: event.orgId,
        rooms,
        data: {
          ...p,
          eventId: event.id,
          occurredAt: event.occurredAt.toISOString(),
        },
      });
    },
  };
}
