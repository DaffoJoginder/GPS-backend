import type { Knex } from "knex";

/**
 * One CSV import: counts and the per-row errors (message keys, capped by the
 * service), so the screen can show a report after the request. file_sha256
 * records which file it was.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("import_jobs", (table) => {
    table.uuid("id").primary().defaultTo(knex.raw("gen_random_uuid()"));
    table
      .uuid("organization_id")
      .notNullable()
      .references("id")
      .inTable("organizations")
      .onDelete("CASCADE");
    table.uuid("site_id");
    table.text("kind").notNullable().defaultTo("PASSENGERS");
    table.text("status").notNullable().defaultTo("RUNNING");
    table.text("file_name");
    table.text("file_sha256").notNullable();
    table.integer("total_rows").notNullable().defaultTo(0);
    table.integer("created_count").notNullable().defaultTo(0);
    table.integer("updated_count").notNullable().defaultTo(0);
    table.integer("failed_count").notNullable().defaultTo(0);
    table.jsonb("errors").notNullable().defaultTo(knex.raw("'[]'::jsonb"));
    table.uuid("created_by");
    table
      .timestamp("created_at", { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
    table.timestamp("completed_at", { useTz: true });
    table
      .foreign(["organization_id", "site_id"])
      .references(["organization_id", "id"])
      .inTable("sites");
    table.index(["organization_id", "created_at"]);
  });
  await knex.raw(
    "ALTER TABLE import_jobs ADD CONSTRAINT import_jobs_status_check CHECK (status IN ('RUNNING', 'COMPLETED', 'FAILED'))",
  );
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("import_jobs");
}
