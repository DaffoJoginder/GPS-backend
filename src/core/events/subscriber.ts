import type { Knex } from "knex";
import type { DomainEventType, StoredDomainEvent } from "./catalogue.js";

export interface SubscriberContext {
  /**
   * The transaction the delivery is completed in: database writes made
   * through it commit together with "done", so they happen once even if the
   * event is delivered again. Side effects outside Postgres (pushes,
   * provider calls) can repeat and must be safe to repeat.
   */
  trx: Knex;
  /** 1 on the first delivery. */
  attempt: number;
}

/**
 * A consumer of domain events. `name` is stored with each delivery, so it
 * must stay stable across releases (renaming it re-delivers nothing and
 * orphans the old rows). `handle` must be idempotent per event id: delivery
 * is at least once (a crash after the handler but before "done" runs it
 * again). Throwing retries the delivery with backoff, up to the
 * dispatcher's max attempts, then marks it DEAD.
 */
export interface EventSubscriber<T extends DomainEventType = DomainEventType> {
  name: string;
  eventTypes: readonly T[];
  handle(event: StoredDomainEvent<T>, ctx: SubscriberContext): Promise<void>;
}

const NAME = /^[a-z0-9][a-z0-9._-]{0,63}$/;

/**
 * The subscribers the worker dispatches to. Modules export their
 * subscribers from their index.ts and the composition root (worker.ts)
 * registers them, so core never imports a module.
 */
export class SubscriberRegistry {
  private readonly subscribers = new Map<string, EventSubscriber>();

  register<T extends DomainEventType>(subscriber: EventSubscriber<T>): this {
    if (!NAME.test(subscriber.name)) {
      throw new Error(`invalid subscriber name: ${subscriber.name}`);
    }
    if (this.subscribers.has(subscriber.name)) {
      throw new Error(`subscriber already registered: ${subscriber.name}`);
    }
    if (subscriber.eventTypes.length === 0) {
      throw new Error(`subscriber ${subscriber.name} has no event types`);
    }
    this.subscribers.set(subscriber.name, subscriber as EventSubscriber);
    return this;
  }

  get(name: string): EventSubscriber | undefined {
    return this.subscribers.get(name);
  }

  names(): string[] {
    return [...this.subscribers.keys()];
  }

  /** (subscriber, event type) pairs, for fan-out. */
  routes(): { subscriber: string; type: string }[] {
    return [...this.subscribers.values()].flatMap((s) =>
      [...new Set(s.eventTypes)].map((type) => ({ subscriber: s.name, type })),
    );
  }
}
