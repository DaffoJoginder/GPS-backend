import type { Knex } from "knex";
import { TenantRepository } from "../../../core/repository/index.js";
import { Tables } from "../../../core/db/index.js";
import type { User } from "../auth.model.js";
import type { Identifier } from "../identifier.js";

export class UsersRepository extends TenantRepository<User> {
  constructor(db: Knex) {
    super(db, Tables.USERS);
  }

  async findByIdentifier(
    orgId: string,
    identifier: Identifier,
  ): Promise<User | undefined> {
    return this.findOne(
      orgId,
      identifier.kind === "email"
        ? { email: identifier.value }
        : { phone: identifier.value },
    );
  }

  async findActiveRiderByPhone(
    orgId: string,
    phone: string,
  ): Promise<User | undefined> {
    return this.findOne(orgId, { phone, status: "ACTIVE", persona: "rider" });
  }

  /**
   * The one lookup across organisations: by the hash of an invite token, a
   * 256-bit random value only the invitee was sent.
   */
  async findInvitedByTokenHash(tokenHash: string): Promise<User | undefined> {
    return (await this.db(this.table)
      .where({ invite_token_hash: tokenHash, status: "INVITED" })
      .where("invite_expires_at", ">", this.db.fn.now())
      .first()) as User | undefined;
  }

  /** Accepts an invite at most once: the token is cleared by the same UPDATE that checks it. */
  async acceptInvite(
    orgId: string,
    tokenHash: string,
    passwordHash: string,
  ): Promise<User | undefined> {
    const [user] = (await this.scoped(orgId)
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
      .returning("*")) as User[];
    return user;
  }

  /** New password and a new token_version, so every access token issued before is refused. */
  async setPassword(
    orgId: string,
    id: string,
    passwordHash: string,
  ): Promise<void> {
    await this.scoped(orgId)
      .where({ id })
      .update({
        password_hash: passwordHash,
        token_version: this.db.raw("token_version + 1"),
        updated_at: this.db.fn.now(),
      });
  }

  async bumpTokenVersion(orgId: string, id: string): Promise<void> {
    await this.scoped(orgId)
      .where({ id })
      .update({
        token_version: this.db.raw("token_version + 1"),
        updated_at: this.db.fn.now(),
      });
  }

  async touchLastLogin(orgId: string, id: string): Promise<void> {
    await this.scoped(orgId)
      .where({ id })
      .update({ last_login_at: this.db.fn.now() });
  }
}
