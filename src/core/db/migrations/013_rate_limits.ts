import type { Knex } from "knex";

/**
 * Fixed-window counters for login lockout, OTP send/verify limits and per-IP
 * throttles. Kept in Postgres (not an optional cache) so a limit can never
 * fail open. `key` is a SHA-256 of the bucket name, so no phone or email is stored.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("rate_limits", (table) => {
    table.text("key").primary();
    table.integer("count").notNullable();
    table.timestamp("window_started_at", { useTz: true }).notNullable();
    table.timestamp("locked_until", { useTz: true });
    table
      .timestamp("updated_at", { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
    table.index(["updated_at"]);
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("rate_limits");
}
