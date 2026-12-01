import type { Knex } from "knex";
import type { Logger } from "pino";
import {
  DomainEventRepository,
  type ClaimedDelivery,
} from "./domain-event.repository.js";
import type { SubscriberRegistry } from "./subscriber.js";

export interface DispatcherOptions {
  intervalMs: number;
  /** Events fanned out and deliveries claimed per poll. */
  batchSize: number;
  /** Attempts before a delivery is DEAD. */
  maxAttempts: number;
  /** How long a claim holds a delivery before another dispatcher may take it over. */
  leaseSeconds?: number;
}

export interface DispatcherStats {
  delivered: number;
  retried: number;
  dead: number;
  /** Completions refused because the lease had passed to another dispatcher. */
  leaseLost: number;
}

const DEFAULT_LEASE_SECONDS = 60;

/** 5 s, 10 s, 20 s, … capped at 15 minutes (attempt is 1-based). */
export function eventBackoffSeconds(attempt: number): number {
  return Math.min(5 * 2 ** Math.max(0, attempt - 1), 900);
}

class LeaseLostError extends Error {
  constructor() {
    super("delivery lease lost");
    this.name = "LeaseLostError";
  }
}

/** Error class (+ Postgres code): never the message, which may hold data. */
function errorLabel(err: unknown): string {
  if (!(err instanceof Error)) return "Error";
  const code = (err as { code?: unknown }).code;
  return typeof code === "string" ? `${err.name}:${code}` : err.name;
}

/**
 * Delivers committed domain events to the registered subscribers, in the
 * worker. Each poll:
 *  1. fans new events out into one delivery row per interested subscriber
 *     (events claimed with SKIP LOCKED);
 *  2. claims due deliveries (SKIP LOCKED + lease) and runs each subscriber
 *     in a transaction that also marks the delivery DONE — conditional on
 *     still holding the claim, so a dispatcher whose lease expired rolls its
 *     work back instead of finishing a delivery another one took over;
 *  3. a failure goes back to PENDING with backoff, or DEAD after
 *     `maxAttempts`.
 * Safe with any number of worker replicas: a delivery is held by one
 * dispatcher at a time, and at least once overall.
 */
export class DomainEventDispatcher {
  readonly stats: DispatcherStats = {
    delivered: 0,
    retried: 0,
    dead: 0,
    leaseLost: 0,
  };
  /** When the last poll finished (metrics). */
  lastRunAt: Date | null = null;
  private timer: NodeJS.Timeout | null = null;
  private running: Promise<unknown> | null = null;
  private readonly repo: DomainEventRepository;

  constructor(
    private readonly db: Knex,
    private readonly registry: SubscriberRegistry,
    private readonly logger: Logger,
    private readonly options: DispatcherOptions,
  ) {
    this.repo = new DomainEventRepository(db);
  }

  start(): void {
    if (this.timer) return;
    const tick = () => {
      if (this.running) return;
      this.running = this.drain()
        .catch((err: unknown) =>
          this.logger.warn({ err }, "domain event dispatch failed"),
        )
        .finally(() => {
          this.running = null;
        });
    };
    this.timer = setInterval(tick, this.options.intervalMs);
    tick();
  }

  async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    await this.running;
  }

  /** Polls until a batch comes back short (bounded), so a backlog clears quickly. */
  private async drain(): Promise<void> {
    for (let i = 0; i < 20; i += 1) {
      const { fannedOut, claimed } = await this.runOnce();
      if (
        fannedOut < this.options.batchSize &&
        claimed < this.options.batchSize
      ) {
        return;
      }
    }
  }

  /** One poll: fan out a batch, then claim and deliver a batch. */
  async runOnce(): Promise<{ fannedOut: number; claimed: number }> {
    const routes = this.registry.routes();
    const fannedOut = await this.repo.fanOut(
      routes,
      this.options.batchSize,
      this.options.maxAttempts,
    );
    const claimed = await this.repo.claim(
      this.registry.names(),
      this.options.batchSize,
      this.options.leaseSeconds ?? DEFAULT_LEASE_SECONDS,
    );
    for (const delivery of claimed) await this.deliver(delivery);
    this.lastRunAt = new Date();
    return { fannedOut, claimed: claimed.length };
  }

  private async deliver(delivery: ClaimedDelivery): Promise<void> {
    const subscriber = this.registry.get(delivery.subscriber);
    const log = {
      eventId: delivery.event.id,
      type: delivery.event.type,
      subscriber: delivery.subscriber,
      attempt: delivery.attempts,
    };
    if (!subscriber || delivery.attempts > delivery.maxAttempts) {
      // Out of attempts (the last holder's lease expired) — never run again.
      await this.repo.fail(delivery, "lease.expired", 0);
      this.stats.dead += 1;
      this.logger.error(log, "domain event delivery dead");
      return;
    }
    try {
      await this.db.transaction(async (trx) => {
        await subscriber.handle(delivery.event, {
          trx,
          attempt: delivery.attempts,
        });
        if (!(await new DomainEventRepository(trx).complete(delivery))) {
          throw new LeaseLostError();
        }
      });
      this.stats.delivered += 1;
    } catch (err) {
      if (err instanceof LeaseLostError) {
        this.stats.leaseLost += 1;
        this.logger.warn(log, "domain event lease lost; rolled back");
        return;
      }
      const status = await this.repo.fail(
        delivery,
        `handler.${errorLabel(err)}`,
        eventBackoffSeconds(delivery.attempts),
      );
      if (status === "DEAD") {
        this.stats.dead += 1;
        this.logger.error(
          { ...log, error: errorLabel(err) },
          "domain event delivery dead after max attempts",
        );
      } else {
        this.stats.retried += 1;
        this.logger.warn(
          { ...log, error: errorLabel(err) },
          "domain event delivery failed; will retry",
        );
      }
    }
  }
}
