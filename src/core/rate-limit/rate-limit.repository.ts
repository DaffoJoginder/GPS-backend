import type { Knex } from "knex";
import { Tables } from "../db/index.js";

export interface RateLimitRow {
  key: string;
  count: number;
  window_started_at: Date;
  locked_until: Date | null;
}

/** The rate_limits table; every write is one atomic statement, safe under concurrent requests. */
export class RateLimitRepository {
  constructor(private readonly db: Knex) {}

  /** Adds one hit to `key`'s window (starting a new window once the old one has passed). */
  async increment(key: string, windowSeconds: number): Promise<RateLimitRow> {
    const table = Tables.RATE_LIMITS;
    const result = await this.db.raw(
      `INSERT INTO ${table} (key, count, window_started_at, updated_at)
       VALUES (?, 1, now(), now())
       ON CONFLICT (key) DO UPDATE SET
         count = CASE WHEN ${table}.window_started_at <= now() - make_interval(secs => ?)
                      THEN 1 ELSE ${table}.count + 1 END,
         window_started_at = CASE WHEN ${table}.window_started_at <= now() - make_interval(secs => ?)
                      THEN now() ELSE ${table}.window_started_at END,
         updated_at = now()
       RETURNING key, count, window_started_at, locked_until`,
      [key, windowSeconds, windowSeconds],
    );
    return (result.rows as RateLimitRow[])[0];
  }

  async lock(key: string, seconds: number): Promise<Date> {
    const [row] = (await this.db(Tables.RATE_LIMITS)
      .where({ key })
      .update({
        locked_until: this.db.raw("now() + make_interval(secs => ?)", [
          seconds,
        ]),
        updated_at: this.db.fn.now(),
      })
      .returning("locked_until")) as { locked_until: Date }[];
    return row.locked_until;
  }

  async find(key: string): Promise<RateLimitRow | undefined> {
    return (await this.db(Tables.RATE_LIMITS).where({ key }).first()) as
      RateLimitRow | undefined;
  }

  async remove(key: string): Promise<void> {
    await this.db(Tables.RATE_LIMITS).where({ key }).del();
  }

  /**
   * Retention: counters untouched for a day are past every window (the
   * longest is 15 minutes) and not locked, so they hold no state.
   */
  async deleteStale(): Promise<number> {
    return (await this.db(Tables.RATE_LIMITS)
      .where("updated_at", "<", this.db.raw("now() - interval '1 day'"))
      .where((q) =>
        q
          .whereNull("locked_until")
          .orWhere("locked_until", "<", this.db.fn.now()),
      )
      .del()) as number;
  }
}
