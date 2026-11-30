import type { Knex } from "knex";

/**
 * Tenant users. Email/phone are unique per organisation (not globally), so
 * every lookup by identifier is made within one organisation. Effective
 * permissions and scope are NOT stored here: they are computed from
 * user_roles on every request, so an expired assignment stops counting at once.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("users", (table) => {
    table.uuid("id").primary().defaultTo(knex.raw("gen_random_uuid()"));
    table
      .uuid("organization_id")
      .notNullable()
      .references("id")
      .inTable("organizations")
      .onDelete("CASCADE");
    table.text("name").notNullable();
    table.text("email");
    table.text("phone");
    table.text("password_hash");
    table.text("status").notNullable();
    table.text("persona").notNullable();
    table.integer("token_version").notNullable().defaultTo(0);
    table.text("preferred_language").notNullable().defaultTo("en");
    table.text("invite_token_hash").unique();
    table.timestamp("invite_expires_at", { useTz: true });
    table.timestamp("last_login_at", { useTz: true });
    table
      .timestamp("created_at", { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
    table
      .timestamp("updated_at", { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
    table.index(["organization_id"]);
  });
  await knex.raw(
    "CREATE UNIQUE INDEX users_org_email_uidx ON users (organization_id, email) WHERE email IS NOT NULL",
  );
  await knex.raw(
    "CREATE UNIQUE INDEX users_org_phone_uidx ON users (organization_id, phone) WHERE phone IS NOT NULL",
  );
  await knex.raw(
    "ALTER TABLE users ADD CONSTRAINT users_status_check CHECK (status IN ('INVITED', 'ACTIVE', 'INACTIVE'))",
  );
  await knex.raw(
    "ALTER TABLE users ADD CONSTRAINT users_identity_check CHECK (email IS NOT NULL OR phone IS NOT NULL)",
  );
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("users");
}
