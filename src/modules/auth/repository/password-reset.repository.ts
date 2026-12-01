import type { Knex } from "knex";
import { BaseRepository } from "../../../core/repository/index.js";
import { Tables } from "../../../core/db/index.js";
import type { Audience } from "../../../core/authorization/index.js";
import type { PasswordReset } from "../auth.model.js";

export class PasswordResetsRepository extends BaseRepository<PasswordReset> {
  constructor(db: Knex) {
    super(db, Tables.PASSWORD_RESETS);
  }

  /** Uses a reset token at most once: check and consume are the same UPDATE. */
  async consume(tokenHash: string): Promise<PasswordReset | undefined> {
    const [row] = (await this.query()
      .where({ token_hash: tokenHash })
      .whereNull("consumed_at")
      .where("expires_at", ">", this.db.fn.now())
      .update({ consumed_at: this.db.fn.now() })
      .returning("*")) as PasswordReset[];
    return row;
  }

  /** Other outstanding links die once one is used. */
  async consumeAllForUser(userId: string, audience: Audience): Promise<void> {
    await this.query()
      .where({ user_id: userId, audience })
      .whereNull("consumed_at")
      .update({ consumed_at: this.db.fn.now() });
  }
}
