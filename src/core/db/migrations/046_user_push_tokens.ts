import type { Knex } from "knex";

/** Push registrations (FCM/APNs/web push tokens); a token belongs to the last user who registered it. */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("user_push_tokens", (table) => {
    table.uuid("id").primary().defaultTo(knex.raw("gen_random_uuid()"));
    table
      .uuid("organization_id")
      .notNullable()
      .references("id")
      .inTable("organizations")
      .onDelete("CASCADE");
    table.uuid("user_id").notNullable();
    table.text("token").notNullable().unique();
    table.text("platform").notNullable();
    table
      .timestamp("created_at", { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
    table
      .timestamp("last_seen_at", { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
    table
      .foreign(["organization_id", "user_id"])
      .references(["organization_id", "id"])
      .inTable("users")
      .onDelete("CASCADE");
    table.index(["user_id"]);
  });
  await knex.raw(
    "ALTER TABLE user_push_tokens ADD CONSTRAINT user_push_tokens_platform_check CHECK (platform IN ('WEB','IOS','ANDROID'))",
  );
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("user_push_tokens");
}
