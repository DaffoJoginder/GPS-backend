import type { Knex } from "knex";

/**
 * Asynchronous report exports. The API inserts a QUEUED row with the
 * validated parameters and the requester's site scope at that time
 * (`site_ids` NULL = whole organisation); a worker claims it with
 * FOR UPDATE SKIP LOCKED and a lease (`locked_until`), writes the file
 * through core/storage and completes it. A download needs a short-lived,
 * single-use link: only the sha256 of its token is kept
 * (`download_token_hash`), cleared when used. After `expires_at` the
 * retention job deletes the file and marks the job EXPIRED.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("report_export_jobs", (table) => {
    table.uuid("id").primary().defaultTo(knex.raw("gen_random_uuid()"));
    table
      .uuid("organization_id")
      .notNullable()
      .references("id")
      .inTable("organizations")
      .onDelete("CASCADE");
    table.uuid("user_id").notNullable();
    table.text("report_code").notNullable();
    table.text("format").notNullable().defaultTo("csv");
    table.jsonb("params").notNullable().defaultTo("{}");
    table.specificType("site_ids", "uuid[]");
    table.text("status").notNullable().defaultTo("QUEUED");
    table.integer("attempts").notNullable().defaultTo(0);
    table.timestamp("locked_until", { useTz: true });
    table.integer("row_count");
    table.bigInteger("size_bytes");
    table.text("storage_key");
    table.text("error_key");
    table.text("download_token_hash");
    table.timestamp("download_token_expires_at", { useTz: true });
    table
      .timestamp("created_at", { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
    table.timestamp("started_at", { useTz: true });
    table.timestamp("completed_at", { useTz: true });
    table.timestamp("expires_at", { useTz: true });
    table
      .foreign(["organization_id", "user_id"])
      .references(["organization_id", "id"])
      .inTable("users")
      .onDelete("CASCADE");
    table.index(["organization_id", "user_id", "created_at"]);
  });
  await knex.raw(`ALTER TABLE report_export_jobs
    ADD CONSTRAINT report_export_jobs_status_check CHECK (status IN ('QUEUED','RUNNING','COMPLETED','FAILED','EXPIRED')),
    ADD CONSTRAINT report_export_jobs_format_check CHECK (format IN ('csv'))`);
  await knex.raw(
    "CREATE INDEX report_export_jobs_claim_idx ON report_export_jobs (created_at) WHERE status IN ('QUEUED','RUNNING')",
  );
  await knex.raw(
    "CREATE INDEX report_export_jobs_expiry_idx ON report_export_jobs (expires_at) WHERE status = 'COMPLETED'",
  );
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("report_export_jobs");
}
