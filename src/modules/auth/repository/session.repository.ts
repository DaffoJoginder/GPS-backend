import type { Knex } from "knex";
import { BaseRepository } from "../../../core/repository/index.js";
import { Tables } from "../../../core/db/index.js";
import type { Audience } from "../../../core/authorization/index.js";
import type { SessionRevokeReason, UserSession } from "../auth.model.js";

export class UserSessionsRepository extends BaseRepository<UserSession> {
  constructor(db: Knex) {
    super(db, Tables.USER_SESSIONS);
  }

  /**
   * Rotation step 1, atomic: revokes the live session holding this token and
   * links it to its replacement. Undefined when the token is unknown, expired
   * or already revoked — including by a concurrent rotation.
   */
  async claimForRotation(
    tokenHash: string,
    replacedById: string,
  ): Promise<UserSession | undefined> {
    const [row] = (await this.query()
      .where({ refresh_token_hash: tokenHash })
      .whereNull("revoked_at")
      .where("expires_at", ">", this.db.fn.now())
      .update({
        revoked_at: this.db.fn.now(),
        revoked_reason: "rotated",
        replaced_by_id: replacedById,
        last_used_at: this.db.fn.now(),
      })
      .returning("*")) as UserSession[];
    return row;
  }

  async findByTokenHash(tokenHash: string): Promise<UserSession | undefined> {
    return this.findOne({ refresh_token_hash: tokenHash });
  }

  async revokeFamily(
    familyId: string,
    reason: SessionRevokeReason,
  ): Promise<void> {
    await this.query()
      .where({ family_id: familyId })
      .whereNull("revoked_at")
      .update({ revoked_at: this.db.fn.now(), revoked_reason: reason });
  }

  async revokeAllForUser(
    userId: string,
    audience: Audience,
    reason: SessionRevokeReason,
  ): Promise<void> {
    await this.query()
      .where({ user_id: userId, audience })
      .whereNull("revoked_at")
      .update({ revoked_at: this.db.fn.now(), revoked_reason: reason });
  }

  /** Signs out every tenant session of an organisation (suspension, cancellation). */
  async revokeAllForOrg(
    orgId: string,
    reason: SessionRevokeReason,
  ): Promise<void> {
    await this.query()
      .where({ organization_id: orgId, audience: "tenant" })
      .whereNull("revoked_at")
      .update({ revoked_at: this.db.fn.now(), revoked_reason: reason });
  }

  /**
   * Whether the session an access token names still belongs to a live family.
   * A session replaced by rotation keeps its access token valid until expiry;
   * logout, revocation and reuse detection end the whole family at once.
   */
  async isFamilyLive(
    sessionId: string,
    userId: string,
    audience: Audience,
  ): Promise<boolean> {
    const row = await this.db(`${this.table} as live`)
      .join(`${this.table} as named`, "named.family_id", "live.family_id")
      .where("named.id", sessionId)
      .where("named.user_id", userId)
      .where("named.audience", audience)
      .whereNull("live.revoked_at")
      .where("live.expires_at", ">", this.db.fn.now())
      .first("live.id");
    return row !== undefined;
  }

  /** The live session of each family (one row per signed-in device). */
  async listLive(userId: string, audience: Audience): Promise<UserSession[]> {
    return (await this.query()
      .where({ user_id: userId, audience })
      .whereNull("revoked_at")
      .where("expires_at", ">", this.db.fn.now())
      .orderBy("last_used_at", "desc")) as UserSession[];
  }

  async findFamilyId(sessionId: string): Promise<string | undefined> {
    const row = (await this.query()
      .where({ id: sessionId })
      .first("family_id")) as { family_id: string } | undefined;
    return row?.family_id;
  }
}
