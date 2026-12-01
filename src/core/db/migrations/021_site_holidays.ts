import type { Knex } from "knex";

/**
 * Per-site holidays. On a date with suspends_transport the trip scheduler
 * (Phase 5) skips the site. The composite foreign key keeps a holiday in its
 * site's organisation.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("site_holidays", (table) => {
    table.uuid("id").primary().defaultTo(knex.raw("gen_random_uuid()"));
    table
      .uuid("organization_id")
      .notNullable()
      .references("id")
      .inTable("organizations")
      .onDelete("CASCADE");
    table.uuid("site_id").notNullable();
    table.date("date").notNullable();
    table.text("name").notNullable().defaultTo("");
    table.boolean("suspends_transport").notNullable().defaultTo(true);
    table
      .timestamp("created_at", { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
    table
      .foreign(["organization_id", "site_id"])
      .references(["organization_id", "id"])
      .inTable("sites")
      .onDelete("CASCADE");
    table.unique(["site_id", "date"]);
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("site_holidays");
}
