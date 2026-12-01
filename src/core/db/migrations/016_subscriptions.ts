import type { Knex } from "knex";

/**
 * An organisation's plan over time. The current subscription is the one row
 * with ended_at NULL; a partial unique index keeps it to one per
 * organisation, so two concurrent plan changes can't both win.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("subscriptions", (table) => {
    table.uuid("id").primary().defaultTo(knex.raw("gen_random_uuid()"));
    table
      .uuid("organization_id")
      .notNullable()
      .references("id")
      .inTable("organizations")
      .onDelete("CASCADE");
    table
      .uuid("plan_id")
      .notNullable()
      .references("id")
      .inTable("plans")
      .onDelete("RESTRICT");
    table.text("kind").notNullable();
    table.text("cycle");
    table.date("start_date").notNullable();
    table.date("end_date");
    table.timestamp("ended_at", { useTz: true });
    table
      .uuid("created_by")
      .references("id")
      .inTable("platform_users")
      .onDelete("SET NULL");
    table
      .timestamp("created_at", { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
    table.index(["organization_id", "created_at"]);
    table.index(["plan_id"]);
  });
  await knex.raw(
    "CREATE UNIQUE INDEX subscriptions_current_uidx ON subscriptions (organization_id) WHERE ended_at IS NULL",
  );
  await knex.raw(
    "ALTER TABLE subscriptions ADD CONSTRAINT subscriptions_kind_check CHECK (kind IN ('TRIAL', 'MANUAL'))",
  );
  await knex.raw(
    "ALTER TABLE subscriptions ADD CONSTRAINT subscriptions_cycle_check CHECK (cycle IS NULL OR cycle IN ('MONTHLY', 'ANNUAL'))",
  );
  await knex.raw(
    "ALTER TABLE subscriptions ADD CONSTRAINT subscriptions_dates_check CHECK (end_date IS NULL OR end_date >= start_date)",
  );
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("subscriptions");
}
