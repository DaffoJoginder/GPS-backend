import type { Knex } from "knex";

/**
 * A role held at a scope: ORG (every site, now and later) or SITE (the sites
 * in user_role_sites). valid_from/valid_until bound a temporary assignment;
 * outside that window it grants nothing.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("user_roles", (table) => {
    table.uuid("id").primary().defaultTo(knex.raw("gen_random_uuid()"));
    table
      .uuid("organization_id")
      .notNullable()
      .references("id")
      .inTable("organizations")
      .onDelete("CASCADE");
    table
      .uuid("user_id")
      .notNullable()
      .references("id")
      .inTable("users")
      .onDelete("CASCADE");
    table
      .uuid("role_id")
      .notNullable()
      .references("id")
      .inTable("roles")
      .onDelete("RESTRICT");
    table.text("scope").notNullable();
    table.timestamp("valid_from", { useTz: true });
    table.timestamp("valid_until", { useTz: true });
    table
      .timestamp("created_at", { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
    table.index(["user_id"]);
    table.index(["role_id"]);
    table.index(["organization_id"]);
  });
  await knex.raw(
    "ALTER TABLE user_roles ADD CONSTRAINT user_roles_scope_check CHECK (scope IN ('ORG', 'SITE'))",
  );
  await knex.raw(
    "ALTER TABLE user_roles ADD CONSTRAINT user_roles_validity_check CHECK (valid_from IS NULL OR valid_until IS NULL OR valid_from < valid_until)",
  );
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("user_roles");
}
