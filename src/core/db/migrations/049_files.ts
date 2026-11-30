import type { Knex } from "knex";

/**
 * Uploaded files (organisation logo, rider and staff photos). The bytes live
 * in core/storage under `storage_key`; `mime` is sniffed from the content
 * (magic bytes), never taken from the uploader's Content-Type. A row exists
 * only once the whole upload is stored within the size limit.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("files", (table) => {
    table.uuid("id").primary().defaultTo(knex.raw("gen_random_uuid()"));
    table
      .uuid("organization_id")
      .notNullable()
      .references("id")
      .inTable("organizations")
      .onDelete("CASCADE");
    table.text("purpose").notNullable();
    table.text("original_name").notNullable();
    table.text("mime").notNullable();
    table.integer("size_bytes").notNullable();
    table.text("sha256").notNullable();
    table.text("storage_key").notNullable().unique();
    table.uuid("created_by");
    table
      .timestamp("created_at", { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
    table.index(["organization_id", "created_at"]);
  });
  await knex.raw(
    "ALTER TABLE files ADD CONSTRAINT files_purpose_check CHECK (purpose IN ('ORG_LOGO', 'PASSENGER_PHOTO', 'STAFF_PHOTO'))",
  );
  await knex.raw(
    "ALTER TABLE files ADD CONSTRAINT files_size_check CHECK (size_bytes > 0)",
  );
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("files");
}
