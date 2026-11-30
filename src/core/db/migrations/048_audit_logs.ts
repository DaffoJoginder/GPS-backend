import type { Knex } from "knex";

/**
 * Security-relevant actions (sign-ins, role and status changes, device
 * allocation, alert handling, invoices, exports). Append-only: a trigger
 * refuses every UPDATE, and the API has no write endpoint; rows are only
 * inserted by core/audit and removed by retention (DELETE stays possible).
 * No foreign keys: an entry outlives the user, organisation or row it names.
 * `data` holds ids and before/after values with secrets stripped.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("audit_logs", (table) => {
    table.uuid("id").primary().defaultTo(knex.raw("gen_random_uuid()"));
    table.uuid("organization_id");
    table.text("actor_type").notNullable();
    table.uuid("actor_id");
    table.text("action").notNullable();
    table.text("entity_type").notNullable();
    table.text("entity_id");
    table.jsonb("data").notNullable().defaultTo("{}");
    table.text("ip");
    table.text("user_agent");
    table
      .timestamp("created_at", { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
  });
  await knex.raw(
    "ALTER TABLE audit_logs ADD CONSTRAINT audit_logs_actor_type_check CHECK (actor_type IN ('USER', 'PLATFORM_USER', 'SYSTEM'))",
  );
  await knex.raw(
    "CREATE INDEX audit_logs_org_created_idx ON audit_logs (organization_id, created_at DESC, id DESC)",
  );
  await knex.raw(
    "CREATE INDEX audit_logs_created_idx ON audit_logs (created_at DESC, id DESC)",
  );
  await knex.raw(
    "CREATE INDEX audit_logs_entity_idx ON audit_logs (entity_type, entity_id)",
  );
  await knex.raw(`
    CREATE FUNCTION audit_logs_refuse_update() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      RAISE EXCEPTION 'audit_logs is append-only';
    END $$`);
  await knex.raw(
    "CREATE TRIGGER audit_logs_no_update BEFORE UPDATE ON audit_logs FOR EACH ROW EXECUTE FUNCTION audit_logs_refuse_update()",
  );
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("audit_logs");
  await knex.raw("DROP FUNCTION IF EXISTS audit_logs_refuse_update()");
}
