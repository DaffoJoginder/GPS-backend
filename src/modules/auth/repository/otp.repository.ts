import type { Knex } from "knex";
import { BaseRepository } from "../../../core/repository/index.js";
import { Tables } from "../../../core/db/index.js";
import type { OtpCode } from "../auth.model.js";

export class OtpCodesRepository extends BaseRepository<OtpCode> {
  constructor(db: Knex) {
    super(db, Tables.OTP_CODES);
  }

  /**
   * Uses up one attempt before the code is compared, in a single UPDATE, so
   * parallel guesses can't all read the same counter: at most `maxAttempts`
   * comparisons ever happen per code. Undefined when the code is unknown,
   * expired, used, or out of attempts.
   */
  async reserveAttempt(
    requestId: string,
    maxAttempts: number,
  ): Promise<OtpCode | undefined> {
    const [row] = (await this.query()
      .where({ request_id: requestId })
      .whereNull("consumed_at")
      .where("expires_at", ">", this.db.fn.now())
      .where("attempts", "<", maxAttempts)
      .update({ attempts: this.db.raw("attempts + 1") })
      .returning("*")) as OtpCode[];
    return row;
  }

  async findByRequestId(requestId: string): Promise<OtpCode | undefined> {
    return this.findOne({ request_id: requestId });
  }

  /** Marks a matched code used; false if another request used it first. */
  async consume(id: string): Promise<boolean> {
    const count = (await this.query()
      .where({ id })
      .whereNull("consumed_at")
      .update({ consumed_at: this.db.fn.now() })) as number;
    return count === 1;
  }
}
