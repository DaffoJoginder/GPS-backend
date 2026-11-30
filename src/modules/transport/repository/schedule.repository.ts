import type { Knex } from "knex";
import { Tables } from "../../../core/db/index.js";

export interface ScheduledSite {
  organization_id: string;
  site_id: string;
  timezone: string;
}

/**
 * The scheduler's cross-organisation reads and its lock. Not a tenant
 * repository on purpose: the job runs for every organisation, so each
 * method says so in its name and returns organisation ids with the rows.
 */
export class ScheduleRepository {
  constructor(private readonly db: Knex) {}

  /** Live sites of organisations that may run (ACTIVE or TRIAL). */
  async activeSitesAcrossOrgs(): Promise<ScheduledSite[]> {
    const s = Tables.SITES;
    const o = Tables.ORGANIZATIONS;
    return (await this.db(s)
      .join(o, `${o}.id`, `${s}.organization_id`)
      .whereIn(`${o}.status`, ["ACTIVE", "TRIAL"])
      .where(`${s}.status`, "ACTIVE")
      .whereNull(`${s}.deleted_at`)
      .orderBy([`${s}.organization_id`, `${s}.id`])
      .select(
        `${s}.organization_id`,
        `${s}.id as site_id`,
        `${s}.timezone`,
      )) as ScheduledSite[];
  }

  /**
   * Tries to take the scheduler's transaction-level advisory lock; false when
   * another instance holds it. Released automatically when the transaction
   * ends, so a crashed instance can't leave it stuck.
   */
  async tryLock(key: number): Promise<boolean> {
    const result = (await this.db.raw(
      "SELECT pg_try_advisory_xact_lock(?) AS locked",
      [key],
    )) as { rows: { locked: boolean }[] };
    return result.rows[0]?.locked === true;
  }
}
