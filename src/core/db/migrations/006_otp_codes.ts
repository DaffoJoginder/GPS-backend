import type { Knex } from "knex";

/**
 * Parent login codes. A request for an unknown phone still stores a row
 * (user_id NULL, a code nobody was sent), so limits and timing don't reveal
 * which phones have accounts.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("otp_codes", (table) => {
    table.uuid("id").primary().defaultTo(knex.raw("gen_random_uuid()"));
    table.uuid("request_id").notNullable().unique();
    table
      .uuid("organization_id")
      .references("id")
      .inTable("organizations")
      .onDelete("CASCADE");
    table.uuid("user_id").references("id").inTable("users").onDelete("CASCADE");
    table.text("phone").notNullable();
    table.text("code_hash").notNullable();
    table.integer("attempts").notNullable().defaultTo(0);
    table.timestamp("expires_at", { useTz: true }).notNullable();
    table.timestamp("consumed_at", { useTz: true });
    table
      .timestamp("created_at", { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
  });
  await knex.raw(
    "CREATE INDEX otp_codes_target_idx ON otp_codes (organization_id, phone, created_at DESC)",
  );
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("otp_codes");
}
