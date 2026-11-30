import type { Knex } from "knex";

/**
 * Platform staff are invited like tenant users (a one-time link to set a
 * password) instead of being emailed a temporary password: password_hash
 * becomes nullable until the invite is accepted.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable("platform_users", (table) => {
    table.text("invite_token_hash").unique();
    table.timestamp("invite_expires_at", { useTz: true });
  });
  await knex.raw(
    "ALTER TABLE platform_users ALTER COLUMN password_hash DROP NOT NULL",
  );
  await knex.raw(
    "ALTER TABLE platform_users DROP CONSTRAINT platform_users_status_check",
  );
  await knex.raw(
    "ALTER TABLE platform_users ADD CONSTRAINT platform_users_status_check CHECK (status IN ('INVITED', 'ACTIVE', 'INACTIVE'))",
  );
  await knex.raw(
    "ALTER TABLE platform_users ADD CONSTRAINT platform_users_password_check CHECK (status = 'INVITED' OR password_hash IS NOT NULL)",
  );
}

export async function down(knex: Knex): Promise<void> {
  // Pending invites can't exist without the columns; drop them first.
  await knex("platform_users")
    .where({ status: "INVITED" })
    .orWhereNull("password_hash")
    .del();
  await knex.raw(
    "ALTER TABLE platform_users DROP CONSTRAINT platform_users_password_check",
  );
  await knex.raw(
    "ALTER TABLE platform_users DROP CONSTRAINT platform_users_status_check",
  );
  await knex.raw(
    "ALTER TABLE platform_users ADD CONSTRAINT platform_users_status_check CHECK (status IN ('ACTIVE', 'INACTIVE'))",
  );
  await knex.raw(
    "ALTER TABLE platform_users ALTER COLUMN password_hash SET NOT NULL",
  );
  await knex.schema.alterTable("platform_users", (table) => {
    table.dropColumn("invite_token_hash");
    table.dropColumn("invite_expires_at");
  });
}
