import type { Knex } from "knex";

export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("organizations", (table) => {
    table.uuid("id").primary().defaultTo(knex.raw("gen_random_uuid()"));
    table.text("slug").notNullable().unique();
    table.text("name").notNullable();
    table.text("status").notNullable().defaultTo("ACTIVE");
    table.text("status_reason");
    table.text("industry").notNullable().defaultTo("SCHOOL");
    table
      .specificType("enabled_modules", "text[]")
      .notNullable()
      .defaultTo(knex.raw("'{}'::text[]"));
    // IANA zone used for day boundaries (attendance, daily distance); timestamps stay UTC.
    table.text("timezone").notNullable().defaultTo("Asia/Kolkata");
    table.text("contact_email");
    table.text("contact_phone");
    table.text("logo_url");
    table.integer("sms_credits_remaining").notNullable().defaultTo(0);
    table.jsonb("default_settings");
    table
      .timestamp("created_at", { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
    table
      .timestamp("updated_at", { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
  });
  await knex.raw(
    "ALTER TABLE organizations ADD CONSTRAINT organizations_status_check CHECK (status IN ('TRIAL', 'ACTIVE', 'SUSPENDED', 'CANCELLED'))",
  );
  await knex.raw(
    "ALTER TABLE organizations ADD CONSTRAINT organizations_slug_check CHECK (slug ~ '^[a-z0-9-]{3,30}$')",
  );
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("organizations");
}
