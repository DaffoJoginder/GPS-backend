import type { Knex } from "knex";
import { DomainEventRepository } from "./domain-event.repository.js";

export {
  DOMAIN_EVENT_TYPES,
  DOMAIN_EVENT_VERSIONS,
  aggregateTypeOf,
  domainEvent,
} from "./catalogue.js";
export type {
  AlertRaisedPayload,
  AlertResolvedPayload,
  DomainEvent,
  DomainEventPayloads,
  DomainEventType,
  StoredDomainEvent,
  TripCancelledPayload,
  TripEndedPayload,
  TripMissedPayload,
  TripStartedPayload,
  TripStopArrivedPayload,
  TripStopDepartedPayload,
} from "./catalogue.js";
export {
  NO_EVENTS,
  bindEventPublisher,
  outboxEventPublisher,
} from "./publisher.js";
export type { BoundEventPublisher, EventPublisher } from "./publisher.js";
export { SubscriberRegistry } from "./subscriber.js";
export type { EventSubscriber, SubscriberContext } from "./subscriber.js";
export { DomainEventDispatcher, eventBackoffSeconds } from "./dispatcher.js";
export type { DispatcherOptions, DispatcherStats } from "./dispatcher.js";
export { DomainEventRepository } from "./domain-event.repository.js";
export type {
  ClaimedDelivery,
  DeliveryStatus,
  EventBacklog,
} from "./domain-event.repository.js";

/** Maintenance job: delivered events older than `days` (all organisations). */
export function domainEventRetentionJob(days: number) {
  return {
    name: "domain-events",
    run: (trx: Knex): Promise<number> =>
      new DomainEventRepository(trx).purgeDeliveredOlderThan(days),
  };
}
