import type { Knex } from "knex";
import { Tables } from "../../../core/db/index.js";
import type { DeliveryRow } from "../notification.model.js";

export type NewDelivery = Pick<
  DeliveryRow,
  | "organization_id"
  | "user_id"
  | "alert_id"
  | "channel"
  | "event_code"
  | "language"
  | "params"
  | "dedupe_key"
  | "max_attempts"
>;

/**
 * The outbox. The worker isn't acting for a user: it claims due rows of
 * every organisation; each row names its organisation and user, and the
 * worker reads the recipient within that organisation.
 */
export class DeliveriesRepository {
  constructor(private readonly db: Knex) {}

  async insertMany(rows: NewDelivery[]): Promise<number> {
    if (rows.length === 0) return 0;
    const created = (await this.db(Tables.NOTIFICATION_DELIVERIES)
      .insert(rows.map((r) => ({ ...r, params: JSON.stringify(r.params) })))
      .onConflict(["user_id", "channel", "dedupe_key"])
      .ignore()
      .returning("id")) as { id: string }[];
    return created.length;
  }

  /**
   * Claims up to `limit` due deliveries for `leaseSeconds` (pending and due,
   * or a lease that expired because a worker died mid-send). SKIP LOCKED
   * lets several workers claim disjoint rows at once. A row whose lease
   * expired after its last allowed attempt is not sent again: it is marked
   * FAILED first, and only rows still under `max_attempts` are reclaimed.
   */
  async claim(limit: number, leaseSeconds: number): Promise<DeliveryRow[]> {
    await this.failExhaustedLeases();
    const t = Tables.NOTIFICATION_DELIVERIES;
    const result = (await this.db.raw(
      `UPDATE ${t} d
          SET status = 'SENDING', attempts = d.attempts + 1,
              locked_until = now() + make_interval(secs => :lease), updated_at = now()
        WHERE d.id IN (
          SELECT id FROM ${t}
           WHERE (status = 'PENDING' AND next_attempt_at <= now())
              OR (status = 'SENDING' AND locked_until < now()
                  AND attempts < max_attempts)
           ORDER BY next_attempt_at
           LIMIT :limit
           FOR UPDATE SKIP LOCKED)
        RETURNING d.*`,
      { limit, lease: leaseSeconds },
    )) as { rows: DeliveryRow[] };
    return result.rows;
  }

  /**
   * SENDING rows whose lease expired (the worker died mid-send) with no
   * attempts left → FAILED, as `markFailed` does for a final failed attempt.
   */
  async failExhaustedLeases(): Promise<number> {
    return (await this.db(Tables.NOTIFICATION_DELIVERIES)
      .where("status", "SENDING")
      .where("locked_until", "<", this.db.fn.now())
      .whereRaw("attempts >= max_attempts")
      .update({
        status: "FAILED",
        locked_until: null,
        last_error: "lease.expired",
        updated_at: this.db.fn.now(),
      })) as number;
  }

  async markSent(id: string, providerMessageId: string | null): Promise<void> {
    await this.db(Tables.NOTIFICATION_DELIVERIES)
      .where({ id, status: "SENDING" })
      .update({
        status: "SENT",
        provider_message_id: providerMessageId,
        sent_at: this.db.fn.now(),
        locked_until: null,
        last_error: null,
        updated_at: this.db.fn.now(),
      });
  }

  /** Back to PENDING after `delaySeconds`, or FAILED once attempts are used up. */
  async markFailed(row: DeliveryRow, error: string, delaySeconds: number) {
    const final = row.attempts >= row.max_attempts;
    await this.db(Tables.NOTIFICATION_DELIVERIES)
      .where({ id: row.id, status: "SENDING" })
      .update({
        status: final ? "FAILED" : "PENDING",
        next_attempt_at: final
          ? this.db.fn.now()
          : this.db.raw("now() + make_interval(secs => ?)", [delaySeconds]),
        locked_until: null,
        last_error: error.slice(0, 200),
        updated_at: this.db.fn.now(),
      });
    return final;
  }

  async markSkipped(id: string, reason: string): Promise<void> {
    await this.db(Tables.NOTIFICATION_DELIVERIES)
      .where({ id, status: "SENDING" })
      .update({
        status: "SKIPPED",
        locked_until: null,
        last_error: reason,
        updated_at: this.db.fn.now(),
      });
  }

  /**
   * A provider status callback: SENT → DELIVERED or FAILED, never backwards
   * (a late "sent" after "delivered" changes nothing). Returns whether a row
   * changed.
   */
  async applyProviderStatus(
    channel: "SMS",
    providerMessageId: string,
    status: "DELIVERED" | "FAILED",
  ): Promise<boolean> {
    const updated = (await this.db(Tables.NOTIFICATION_DELIVERIES)
      .where({ channel, provider_message_id: providerMessageId })
      .whereIn("status", ["SENT"])
      .update({
        status,
        delivered_at: status === "DELIVERED" ? this.db.fn.now() : null,
        last_error: status === "FAILED" ? "provider.undelivered" : null,
        updated_at: this.db.fn.now(),
      })) as number;
    return updated > 0;
  }

  /** Metrics (all organisations): unsent outbox rows by status, and the oldest one's age. */
  async backlogAcrossOrgs(): Promise<{
    pending: number;
    sending: number;
    failed: number;
    oldestPendingSeconds: number;
  }> {
    const result = (await this.db.raw(
      `SELECT count(*) FILTER (WHERE status = 'PENDING')::int AS pending,
              count(*) FILTER (WHERE status = 'SENDING')::int AS sending,
              count(*) FILTER (WHERE status = 'FAILED')::int AS failed,
              COALESCE(EXTRACT(EPOCH FROM now() - min(created_at)
                FILTER (WHERE status IN ('PENDING','SENDING'))), 0)::float8 AS age
         FROM ${Tables.NOTIFICATION_DELIVERIES}
        WHERE status IN ('PENDING','SENDING','FAILED')`,
    )) as {
      rows: { pending: number; sending: number; failed: number; age: number }[];
    };
    const row = result.rows[0];
    return {
      pending: row?.pending ?? 0,
      sending: row?.sending ?? 0,
      failed: row?.failed ?? 0,
      oldestPendingSeconds: Math.max(0, Number(row?.age ?? 0)),
    };
  }

  /** Retention (all organisations): finished outbox rows older than `days`. */
  async purgeFinishedOlderThan(days: number): Promise<number> {
    return (await this.db(Tables.NOTIFICATION_DELIVERIES)
      .whereIn("status", ["SENT", "DELIVERED", "FAILED", "SKIPPED"])
      .where(
        "created_at",
        "<",
        this.db.raw("now() - make_interval(days => ?)", [days]),
      )
      .del()) as number;
  }
}
