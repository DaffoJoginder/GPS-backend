import type { Knex } from "knex";
import { BaseRepository } from "../../../core/repository/index.js";
import { Tables } from "../../../core/db/index.js";
import type { PlatformUser } from "../auth.model.js";

export class PlatformUsersRepository extends BaseRepository<PlatformUser> {
  constructor(db: Knex) {
    super(db, Tables.PLATFORM_USERS);
  }

  async findByEmail(email: string): Promise<PlatformUser | undefined> {
    return this.findOne({ email });
  }

  async setPassword(id: string, passwordHash: string): Promise<void> {
    await this.query()
      .where({ id })
      .update({
        password_hash: passwordHash,
        token_version: this.db.raw("token_version + 1"),
        updated_at: this.db.fn.now(),
      });
  }

  /** By the hash of an invite token (a 256-bit value only the invitee was sent). */
  async findInvitedByTokenHash(
    tokenHash: string,
  ): Promise<PlatformUser | undefined> {
    return (await this.query()
      .where({ invite_token_hash: tokenHash, status: "INVITED" })
      .where("invite_expires_at", ">", this.db.fn.now())
      .first()) as PlatformUser | undefined;
  }

  /** Accepts an invite at most once: the token is cleared by the same UPDATE that checks it. */
  async acceptInvite(
    tokenHash: string,
    passwordHash: string,
  ): Promise<PlatformUser | undefined> {
    const [user] = (await this.query()
      .where({ invite_token_hash: tokenHash, status: "INVITED" })
      .where("invite_expires_at", ">", this.db.fn.now())
      .update({
        password_hash: passwordHash,
        status: "ACTIVE",
        invite_token_hash: null,
        invite_expires_at: null,
        token_version: this.db.raw("token_version + 1"),
        last_login_at: this.db.fn.now(),
        updated_at: this.db.fn.now(),
      })
      .returning("*")) as PlatformUser[];
    return user;
  }

  async bumpTokenVersion(id: string): Promise<void> {
    await this.query()
      .where({ id })
      .update({
        token_version: this.db.raw("token_version + 1"),
        updated_at: this.db.fn.now(),
      });
  }

  async touchLastLogin(id: string): Promise<void> {
    await this.query()
      .where({ id })
      .update({ last_login_at: this.db.fn.now() });
  }
}
