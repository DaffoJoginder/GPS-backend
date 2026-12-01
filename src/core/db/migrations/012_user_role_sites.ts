import type { Knex } from "knex";

export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("user_role_sites", (table) => {
    table
      .uuid("user_role_id")
      .notNullable()
      .references("id")
      .inTable("user_roles")
      .onDelete("CASCADE");
    table
      .uuid("site_id")
      .notNullable()
      .references("id")
      .inTable("sites")
      .onDelete("CASCADE");
    table.primary(["user_role_id", "site_id"]);
    table.index(["site_id"]);
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("user_role_sites");
}
