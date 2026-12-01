import type { Knex } from "knex";

export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("platform_users", (table) => {
    table.uuid("id").primary().defaultTo(knex.raw("gen_random_uuid()"));
    table.text("name").notNullable();
    table.text("email").notNullable().unique();
    table.text("password_hash").notNullable();
    table.text("status").notNullable().defaultTo("ACTIVE");
    table.text("role").notNullable().defaultTo("SA");
    table
      .specificType("permissions", "text[]")
      .notNullable()
      .defaultTo(knex.raw("'{}'::text[]"));
    table.integer("token_version").notNullable().defaultTo(0);
    table.timestamp("last_login_at", { useTz: true });
    table
      .timestamp("created_at", { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
    table
      .timestamp("updated_at", { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
  });
  await knex.raw(
    "ALTER TABLE platform_users ADD CONSTRAINT platform_users_status_check CHECK (status IN ('ACTIVE', 'INACTIVE'))",
  );
  await knex.raw(
    "ALTER TABLE platform_users ADD CONSTRAINT platform_users_role_check CHECK (role IN ('SA', 'PS', 'FINANCE', 'OPS'))",
  );
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("platform_users");
}
