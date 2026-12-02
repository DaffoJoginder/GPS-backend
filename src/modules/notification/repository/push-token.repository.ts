import type { Knex } from "knex";
import { Tables } from "../../../core/db/index.js";
import type { PushTarget } from "../../../core/push/index.js";
import type { PushPlatform } from "../notification.model.js";

const MAX_TOKENS_PER_USER = 10;

export class PushTokensRepository {
  constructor(private readonly db: Knex) {}

  /**
   * Registers a token for the user. A token already held by another account
   * (a shared device that switched users) moves to this user — tokens are
   * globally unique, so it must never notify both. Keeps the newest 10.
   */
  async register(
    orgId: string,
    userId: string,
    token: string,
    platform: PushPlatform,
    keys: { p256dh: string; auth: string } | null = null,
  ): Promise<void> {
    const p256dh = keys?.p256dh ?? null;
    const auth = keys?.auth ?? null;
    await this.db.transaction(async (trx) => {
      await trx(Tables.USER_PUSH_TOKENS)
        .insert({
          organization_id: orgId,
          user_id: userId,
          token,
          platform,
          p256dh,
          auth,
        })
        .onConflict("token")
        .merge({
          organization_id: orgId,
          user_id: userId,
          platform,
          p256dh,
          auth,
          last_seen_at: trx.fn.now(),
        });
      await trx(Tables.USER_PUSH_TOKENS)
        .where({ organization_id: orgId, user_id: userId })
        .whereNotIn(
          "id",
          trx(Tables.USER_PUSH_TOKENS)
            .where({ organization_id: orgId, user_id: userId })
            .orderBy("last_seen_at", "desc")
            .limit(MAX_TOKENS_PER_USER)
            .select("id"),
        )
        .del();
    });
  }

  /** Removes the caller's own token only. */
  async remove(orgId: string, userId: string, token: string): Promise<void> {
    await this.db(Tables.USER_PUSH_TOKENS)
      .where({ organization_id: orgId, user_id: userId, token })
      .del();
  }

  /** The user's registrations, as the push provider addresses them. */
  async targetsOf(orgId: string, userId: string): Promise<PushTarget[]> {
    const rows = (await this.db(Tables.USER_PUSH_TOKENS)
      .where({ organization_id: orgId, user_id: userId })
      .select("token", "platform", "p256dh", "auth")) as {
      token: string;
      platform: PushPlatform;
      p256dh: string | null;
      auth: string | null;
    }[];
    return rows.map((r) => ({
      token: r.token,
      platform: r.platform,
      keys: r.p256dh && r.auth ? { p256dh: r.p256dh, auth: r.auth } : null,
    }));
  }

  /** Which of these users have at least one token. */
  async usersWithTokens(
    orgId: string,
    userIds: string[],
  ): Promise<Set<string>> {
    if (userIds.length === 0) return new Set();
    const rows = (await this.db(Tables.USER_PUSH_TOKENS)
      .where({ organization_id: orgId })
      .whereIn("user_id", userIds)
      .distinct("user_id")) as { user_id: string }[];
    return new Set(rows.map((r) => r.user_id));
  }

  async forget(tokens: string[]): Promise<void> {
    if (tokens.length === 0) return;
    await this.db(Tables.USER_PUSH_TOKENS).whereIn("token", tokens).del();
  }
}
