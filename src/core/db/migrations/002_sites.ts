import type { Knex } from "knex";

export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("sites", (table) => {
    table.uuid("id").primary().defaultTo(knex.raw("gen_random_uuid()"));
    table
      .uuid("organization_id")
      .notNullable()
      .references("id")
      .inTable("organizations")
      .onDelete("CASCADE");
    table.text("name").notNullable();
    table.text("code").notNullable();
    table.text("status").notNullable().defaultTo("ACTIVE");
    table.text("board");
    table.text("address").notNullable().defaultTo("");
    table.double("latitude");
    table.double("longitude");
    table.text("timezone").notNullable().defaultTo("Asia/Kolkata");
    table.jsonb("contacts");
    table.jsonb("settings");
    table.timestamp("deleted_at", { useTz: true });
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
    "CREATE UNIQUE INDEX sites_org_code_uidx ON sites (organization_id, lower(code))",
  );
  await knex.raw(
    "ALTER TABLE sites ADD CONSTRAINT sites_status_check CHECK (status IN ('ACTIVE', 'INACTIVE'))",
  );
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("sites");
}
