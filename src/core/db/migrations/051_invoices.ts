import type { Knex } from "knex";

/**
 * Invoices issued by platform finance staff (no payment provider yet:
 * "paid" is recorded by hand with a reference). Amounts are integer minor
 * units (paise). Numbers come from a sequence, so two concurrent issues
 * can't take the same number (the old code read the latest number and
 * added one). Overdue = ISSUED past due_date, computed when read.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.raw("CREATE SEQUENCE invoice_number_seq");
  await knex.schema.createTable("invoices", (table) => {
    table.uuid("id").primary().defaultTo(knex.raw("gen_random_uuid()"));
    table
      .uuid("organization_id")
      .notNullable()
      .references("id")
      .inTable("organizations")
      .onDelete("CASCADE");
    table
      .uuid("subscription_id")
      .references("id")
      .inTable("subscriptions")
      .onDelete("SET NULL");
    table.text("number").notNullable().unique();
    table.text("status").notNullable().defaultTo("ISSUED");
    table.text("currency").notNullable().defaultTo("INR");
    table.bigInteger("subtotal_minor").notNullable();
    table.bigInteger("tax_minor").notNullable().defaultTo(0);
    table.text("description");
    table.date("period_start");
    table.date("period_end");
    table.date("due_date").notNullable();
    table
      .timestamp("issued_at", { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
    table.timestamp("paid_at", { useTz: true });
    table.text("payment_reference");
    table.timestamp("voided_at", { useTz: true });
    table
      .uuid("created_by")
      .references("id")
      .inTable("platform_users")
      .onDelete("SET NULL");
    table.index(["organization_id", "issued_at"]);
  });
  await knex.raw(`ALTER TABLE invoices
    ADD CONSTRAINT invoices_status_check CHECK (status IN ('ISSUED','PAID','VOID')),
    ADD CONSTRAINT invoices_amounts_check CHECK (subtotal_minor >= 0 AND tax_minor >= 0),
    ADD CONSTRAINT invoices_currency_check CHECK (currency ~ '^[A-Z]{3}$'),
    ADD CONSTRAINT invoices_period_check CHECK (period_end IS NULL OR period_start IS NULL OR period_end >= period_start)`);
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("invoices");
  await knex.raw("DROP SEQUENCE IF EXISTS invoice_number_seq");
}
