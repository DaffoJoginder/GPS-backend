import type { Knex } from "knex";

/**
 * India's DLT rules: an SMS body must match a template registered with the
 * carrier. An SMS template (system or an organisation's override) may carry
 * that registration's 19-digit id, which the SMS provider sends along.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable("notification_templates", (table) => {
    table.text("dlt_template_id");
  });
  await knex.raw(
    "ALTER TABLE notification_templates ADD CONSTRAINT notification_templates_dlt_check CHECK (dlt_template_id IS NULL OR (channel = 'SMS' AND dlt_template_id ~ '^[0-9]{19}$'))",
  );
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.alterTable("notification_templates", (table) => {
    table.dropColumn("dlt_template_id");
  });
}
