import type { Knex } from "knex";
import type { DomainEvent } from "./catalogue.js";
import { DomainEventRepository } from "./domain-event.repository.js";

/**
 * The port modules publish domain events through. `publish` writes the event
 * with `trx` — the caller's transaction — so it commits or rolls back with
 * the change it announces: a rolled-back trip start never emits
 * `trip.started`. Nothing is sent from here; the worker's dispatcher
 * delivers committed events to subscribers.
 */
export interface EventPublisher {
  publish(trx: Knex, event: DomainEvent): Promise<void>;
}

/** The Postgres outbox (`domain_events`). */
export const outboxEventPublisher: EventPublisher = {
  async publish(trx, event) {
    await new DomainEventRepository(trx).insert(event);
  },
};

/**
 * A publisher bound to one Knex (the app DB or a transaction), for
 * repository bundles: `repos.events.publish(event)` inside a transaction
 * runner writes in that transaction, like `repos.audit.record`.
 */
export interface BoundEventPublisher {
  publish(event: DomainEvent): Promise<void>;
}

export function bindEventPublisher(
  db: Knex,
  publisher: EventPublisher = outboxEventPublisher,
): BoundEventPublisher {
  return { publish: (event) => publisher.publish(db, event) };
}

/** Publishes nothing (scripts, unit tests). */
export const NO_EVENTS: BoundEventPublisher = {
  publish: async () => undefined,
};
