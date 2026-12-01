import type { Knex } from "knex";
import { Tables } from "../db/index.js";
import type {
  DomainEvent,
  DomainEventType,
  StoredDomainEvent,
} from "./catalogue.js";

export type DeliveryStatus = "PENDING" | "PROCESSING" | "DONE" | "DEAD";

/** A claimed delivery with its event. */
export interface ClaimedDelivery {
  subscriber: string;
  attempts: number;
  maxAttempts: number;
  event: StoredDomainEvent;
}

interface ClaimedRow {
  event_id: string;
  subscriber: string;
  attempts: number;
  max_attempts: number;
  organization_id: string;
  type: DomainEventType;
  version: number;
  aggregate_type: string;
  aggregate_id: string;
  payload: unknown;
  occurred_at: Date;
  created_at: Date;
}

export interface EventBacklog {
  /** Events not yet fanned out to subscribers. */
  unfanned: number;
  /** Deliveries waiting or in progress, per subscriber. */
  pending: Record<string, number>;
  /** Deliveries out of attempts, per subscriber. */
  dead: Record<string, number>;
  /** Age in seconds of the oldest event not fanned out or delivery not done (0 when none). */
  oldestPendingSeconds: number;
}

/**
 * The domain-event outbox (`domain_events`) and its per-subscriber delivery
 * rows. Not a tenant repository: the publisher writes the caller's
 * organisation into each row, and the dispatcher works across organisations
 * (each event names its own).
 */
export class DomainEventRepository {
  constructor(private readonly db: Knex) {}

  async insert(event: DomainEvent): Promise<string> {
    if (!event.orgId) throw new Error("domain event: an orgId is required");
    const [row] = (await this.db(Tables.DOMAIN_EVENTS)
      .insert({
        organization_id: event.orgId,
        type: event.type,
        version: event.version,
        aggregate_type: event.aggregateType,
        aggregate_id: event.aggregateId,
        payload: JSON.stringify(event.payload),
        occurred_at: event.occurredAt,
      })
      .returning("id")) as { id: string }[];
    return row.id;
  }

  /**
   * Creates the delivery rows of up to `limit` new events: one per
   * subscriber whose `types` include the event's type. Events are claimed
   * with SKIP LOCKED, so concurrent dispatchers fan out disjoint batches;
   * ON CONFLICT keeps a repeat harmless. Returns how many events it handled.
   */
  async fanOut(
    routes: { subscriber: string; type: string }[],
    limit: number,
    maxAttempts: number,
  ): Promise<number> {
    const result = (await this.db.raw(
      `WITH batch AS (
         SELECT id, type FROM ${Tables.DOMAIN_EVENTS}
          WHERE fanned_out_at IS NULL
          ORDER BY created_at
          LIMIT :limit
          FOR UPDATE SKIP LOCKED
       ), routes AS (
         SELECT * FROM jsonb_to_recordset(CAST(:routes AS jsonb)) AS r(subscriber text, type text)
       ), created AS (
         INSERT INTO ${Tables.DOMAIN_EVENT_DELIVERIES} (event_id, subscriber, max_attempts)
         SELECT b.id, r.subscriber, :maxAttempts
           FROM batch b JOIN routes r ON r.type = b.type
         ON CONFLICT DO NOTHING
         RETURNING 1
       ), marked AS (
         UPDATE ${Tables.DOMAIN_EVENTS} e SET fanned_out_at = now()
           FROM batch b WHERE e.id = b.id
         RETURNING e.id
       )
       SELECT (SELECT count(*) FROM marked)::int AS events,
              (SELECT count(*) FROM created)::int AS deliveries`,
      { limit, routes: JSON.stringify(routes), maxAttempts },
    )) as { rows: { events: number; deliveries: number }[] };
    return result.rows[0]?.events ?? 0;
  }

  /**
   * Claims up to `limit` due deliveries of the given subscribers for
   * `leaseSeconds`: PENDING and due, or PROCESSING with an expired lease (a
   * dispatcher died mid-run). SKIP LOCKED lets dispatchers claim disjoint
   * rows; `attempts` is incremented by the claim, so the completion below
   * can tell a stale holder from the current one.
   */
  async claim(
    subscribers: string[],
    limit: number,
    leaseSeconds: number,
  ): Promise<ClaimedDelivery[]> {
    if (subscribers.length === 0) return [];
    const result = (await this.db.raw(
      `WITH claimed AS (
         UPDATE ${Tables.DOMAIN_EVENT_DELIVERIES} d
            SET status = 'PROCESSING', attempts = d.attempts + 1,
                locked_until = now() + make_interval(secs => :lease), updated_at = now()
          WHERE (d.event_id, d.subscriber) IN (
            SELECT event_id, subscriber FROM ${Tables.DOMAIN_EVENT_DELIVERIES}
             WHERE subscriber = ANY(string_to_array(:subscribers, ','))
               AND ((status = 'PENDING' AND next_attempt_at <= now())
                 OR (status = 'PROCESSING' AND locked_until < now()))
             ORDER BY next_attempt_at, created_at
             LIMIT :limit
             FOR UPDATE SKIP LOCKED)
         RETURNING d.event_id, d.subscriber, d.attempts, d.max_attempts
       )
       SELECT c.*, e.organization_id, e.type, e.version, e.aggregate_type,
              e.aggregate_id, e.payload, e.occurred_at, e.created_at
         FROM claimed c JOIN ${Tables.DOMAIN_EVENTS} e ON e.id = c.event_id
        ORDER BY e.created_at`,
      { subscribers: subscribers.join(","), limit, lease: leaseSeconds },
    )) as { rows: ClaimedRow[] };
    return result.rows.map((row) => ({
      subscriber: row.subscriber,
      attempts: row.attempts,
      maxAttempts: row.max_attempts,
      event: {
        id: row.event_id,
        type: row.type,
        version: row.version,
        orgId: row.organization_id,
        aggregateType: row.aggregate_type,
        aggregateId: row.aggregate_id,
        payload: row.payload as never,
        occurredAt: new Date(row.occurred_at),
        createdAt: new Date(row.created_at),
      },
    }));
  }

  /**
   * DONE, only while this claim (same attempt) still holds the row. Run in
   * the subscriber's transaction: false means the lease was lost, and the
   * caller rolls the subscriber's writes back.
   */
  async complete(delivery: ClaimedDelivery): Promise<boolean> {
    const n = (await this.db(Tables.DOMAIN_EVENT_DELIVERIES)
      .where({
        event_id: delivery.event.id,
        subscriber: delivery.subscriber,
        status: "PROCESSING",
        attempts: delivery.attempts,
      })
      .update({
        status: "DONE",
        completed_at: this.db.fn.now(),
        locked_until: null,
        last_error: null,
        updated_at: this.db.fn.now(),
      })) as number;
    return n > 0;
  }

  /** Back to PENDING after `delaySeconds`, or DEAD once attempts are used up. */
  async fail(
    delivery: ClaimedDelivery,
    error: string,
    delaySeconds: number,
  ): Promise<DeliveryStatus | null> {
    const dead = delivery.attempts >= delivery.maxAttempts;
    const n = (await this.db(Tables.DOMAIN_EVENT_DELIVERIES)
      .where({
        event_id: delivery.event.id,
        subscriber: delivery.subscriber,
        status: "PROCESSING",
        attempts: delivery.attempts,
      })
      .update({
        status: dead ? "DEAD" : "PENDING",
        next_attempt_at: dead
          ? this.db.fn.now()
          : this.db.raw("now() + make_interval(secs => ?)", [delaySeconds]),
        locked_until: null,
        last_error: error.slice(0, 200),
        updated_at: this.db.fn.now(),
      })) as number;
    if (n === 0) return null;
    return dead ? "DEAD" : "PENDING";
  }

  /** Retention: events older than `days` whose every delivery is DONE (DEAD ones are kept). */
  async purgeDeliveredOlderThan(days: number): Promise<number> {
    return (await this.db(Tables.DOMAIN_EVENTS)
      .whereNotNull("fanned_out_at")
      .where(
        "created_at",
        "<",
        this.db.raw("now() - make_interval(days => ?)", [days]),
      )
      .whereNotExists((sub) =>
        sub
          .select(this.db.raw("1"))
          .from(Tables.DOMAIN_EVENT_DELIVERIES)
          .whereRaw(
            `${Tables.DOMAIN_EVENT_DELIVERIES}.event_id = ${Tables.DOMAIN_EVENTS}.id`,
          )
          .whereNot("status", "DONE"),
      )
      .del()) as number;
  }

  /** Backlog and dead counts for the worker's metrics. */
  async backlog(): Promise<EventBacklog> {
    const [unfanned, deliveries, oldest] = await Promise.all([
      this.db(Tables.DOMAIN_EVENTS)
        .whereNull("fanned_out_at")
        .count({ n: "*" }) as Promise<{ n: string }[]>,
      this.db(Tables.DOMAIN_EVENT_DELIVERIES)
        .whereIn("status", ["PENDING", "PROCESSING", "DEAD"])
        .groupBy("subscriber", "status")
        .select("subscriber", "status")
        .count({ n: "*" }) as Promise<
        { subscriber: string; status: DeliveryStatus; n: string }[]
      >,
      this.db.raw(
        `SELECT COALESCE(EXTRACT(EPOCH FROM now() - LEAST(
            (SELECT min(created_at) FROM ${Tables.DOMAIN_EVENTS} WHERE fanned_out_at IS NULL),
            (SELECT min(created_at) FROM ${Tables.DOMAIN_EVENT_DELIVERIES} WHERE status IN ('PENDING','PROCESSING')))), 0)::float8 AS age`,
      ) as Promise<{ rows: { age: number }[] }>,
    ]);
    const pending: Record<string, number> = {};
    const dead: Record<string, number> = {};
    for (const row of deliveries) {
      const target = row.status === "DEAD" ? dead : pending;
      target[row.subscriber] = (target[row.subscriber] ?? 0) + Number(row.n);
    }
    return {
      unfanned: Number(unfanned[0]?.n ?? 0),
      pending,
      dead,
      oldestPendingSeconds: Math.max(0, Number(oldest.rows[0]?.age ?? 0)),
    };
  }
}
