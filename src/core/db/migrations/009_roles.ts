import type { Knex } from "knex";

/** organization_id NULL = a read-only system role (system_key set); tenants clone it to customise. */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("roles", (table) => {
    table.uuid("id").primary().defaultTo(knex.raw("gen_random_uuid()"));
    table
      .uuid("organization_id")
      .references("id")
      .inTable("organizations")
      .onDelete("CASCADE");
    table.text("system_key").unique();
    table.text("name").notNullable();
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
    "CREATE UNIQUE INDEX roles_org_name_uidx ON roles (COALESCE(organization_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name))",
  );
  await knex.raw(
    "ALTER TABLE roles ADD CONSTRAINT roles_system_check CHECK ((organization_id IS NULL) = (system_key IS NOT NULL))",
  );
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("roles");
}
