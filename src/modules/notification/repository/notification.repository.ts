import type { Knex } from "knex";
import { Tables } from "../../../core/db/index.js";
import { TenantRepository } from "../../../core/repository/index.js";
import type { NotificationRow } from "../notification.model.js";

export type NewNotification = Omit<
  NotificationRow,
  "id" | "read_at" | "created_at"
>;

/** The inbox. Reads and changes are always the caller's own rows (org + user). */
export class NotificationsRepository extends TenantRepository<NotificationRow> {
  constructor(db: Knex) {
    super(db, Tables.NOTIFICATIONS);
  }

  /** Inserts once per (user, dedupe key); returns only the rows created now. */
  async insertMany(rows: NewNotification[]): Promise<NotificationRow[]> {
    if (rows.length === 0) return [];
    return (await this.db(this.table)
      .insert(rows.map((r) => ({ ...r, params: JSON.stringify(r.params) })))
      .onConflict(["user_id", "dedupe_key"])
      .ignore()
      .returning("*")) as NotificationRow[];
  }

  async listForUser(
    orgId: string,
    userId: string,
    options: { unreadOnly: boolean; page: number; pageSize: number },
  ): Promise<{ data: NotificationRow[]; total: number }> {
    const base = this.scoped(orgId).where({ user_id: userId });
    if (options.unreadOnly) base.whereNull("read_at");
    const [{ count }] = (await base.clone().count({ count: "*" })) as {
      count: string;
    }[];
    const data = (await base
      .orderBy([
        { column: "created_at", order: "desc" },
        { column: "id", order: "desc" },
      ])
      .limit(options.pageSize)
      .offset((options.page - 1) * options.pageSize)) as NotificationRow[];
    return { data, total: Number(count) };
  }

  /** The inbox row an outbox delivery announces (same user and dedupe key), if any. */
  async idByDedupeKey(
    orgId: string,
    userId: string,
    dedupeKey: string,
  ): Promise<string | null> {
    const row = (await this.db(Tables.NOTIFICATIONS)
      .where({
        organization_id: orgId,
        user_id: userId,
        dedupe_key: dedupeKey,
      })
      .first("id")) as { id: string } | undefined;
    return row?.id ?? null;
  }

  async unreadCount(orgId: string, userId: string): Promise<number> {
    const [{ count }] = (await this.scoped(orgId)
      .where({ user_id: userId })
      .whereNull("read_at")
      .count({ count: "*" })) as { count: string }[];
    return Number(count);
  }

  async markRead(
    orgId: string,
    userId: string,
    id: string,
  ): Promise<NotificationRow | undefined> {
    const [row] = (await this.scoped(orgId)
      .where({ user_id: userId, id })
      .update({ read_at: this.db.raw("COALESCE(read_at, now())") })
      .returning("*")) as NotificationRow[];
    return row;
  }

  async markAllRead(orgId: string, userId: string): Promise<number> {
    return (await this.scoped(orgId)
      .where({ user_id: userId })
      .whereNull("read_at")
      .update({ read_at: this.db.fn.now() })) as number;
  }

  /** Retention (all organisations): inbox rows older than `days`. */
  async purgeOlderThan(days: number): Promise<number> {
    return (await this.db(this.table)
      .where(
        "created_at",
        "<",
        this.db.raw("now() - make_interval(days => ?)", [days]),
      )
      .del()) as number;
  }
}
