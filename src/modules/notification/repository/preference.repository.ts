import type { Knex } from "knex";
import { Tables } from "../../../core/db/index.js";
import type { Channel } from "../notification.model.js";

export interface PreferenceRow {
  user_id: string;
  event_code: string;
  channel: Channel;
  enabled: boolean;
}

export class PreferencesRepository {
  constructor(private readonly db: Knex) {}

  async forUser(orgId: string, userId: string): Promise<PreferenceRow[]> {
    return (await this.db(Tables.NOTIFICATION_PREFERENCES).where({
      organization_id: orgId,
      user_id: userId,
    })) as PreferenceRow[];
  }

  /** Every stored choice of these users for one event (fan-out: one query). */
  async forUsers(
    orgId: string,
    userIds: string[],
    eventCode: string,
  ): Promise<PreferenceRow[]> {
    if (userIds.length === 0) return [];
    return (await this.db(Tables.NOTIFICATION_PREFERENCES)
      .where({ organization_id: orgId, event_code: eventCode })
      .whereIn("user_id", userIds)) as PreferenceRow[];
  }

  async upsert(
    orgId: string,
    userId: string,
    rows: { event_code: string; channel: Channel; enabled: boolean }[],
  ): Promise<void> {
    if (rows.length === 0) return;
    await this.db(Tables.NOTIFICATION_PREFERENCES)
      .insert(
        rows.map((r) => ({ ...r, organization_id: orgId, user_id: userId })),
      )
      .onConflict(["user_id", "event_code", "channel"])
      .merge(["enabled", "updated_at"]);
  }
}
