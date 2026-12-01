import type { Knex } from "knex";

/**
 * One row per refresh token. Rotation revokes the row and links it to its
 * replacement (same family_id); presenting a rotated token again revokes the
 * whole family. `user_id` points at users or platform_users depending on
 * `audience`, so it carries no foreign key.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("user_sessions", (table) => {
    table.uuid("id").primary();
    table.uuid("user_id").notNullable();
    table.text("audience").notNullable();
    table
      .uuid("organization_id")
      .references("id")
      .inTable("organizations")
      .onDelete("CASCADE");
    table.uuid("family_id").notNullable();
    table.text("refresh_token_hash").notNullable().unique();
    table.uuid("replaced_by_id");
    table.boolean("is_parent").notNullable().defaultTo(false);
    table.text("ip");
    table.text("user_agent");
    table.timestamp("expires_at", { useTz: true }).notNullable();
    table.timestamp("revoked_at", { useTz: true });
    table.text("revoked_reason");
    table
      .timestamp("last_used_at", { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
    table
      .timestamp("created_at", { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
    table.index(["user_id", "audience"]);
    table.index(["family_id"]);
  });
  await knex.raw(
    "ALTER TABLE user_sessions ADD CONSTRAINT user_sessions_audience_check CHECK (audience IN ('tenant', 'platform'))",
  );
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("user_sessions");
}
