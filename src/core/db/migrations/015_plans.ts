import type { Knex } from "knex";

/**
 * Subscription plans. Limits are columns (NULL = unlimited) rather than a
 * jsonb bag, so usage checks are plain comparisons. feature_keys gate the
 * permissions whose permissions.feature_key they name. industry NULL means
 * the plan fits every industry.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("plans", (table) => {
    table.uuid("id").primary().defaultTo(knex.raw("gen_random_uuid()"));
    table.text("name").notNullable();
    table.text("industry");
    table.integer("max_sites");
    table.integer("max_vehicles");
    table.integer("max_passengers");
    table.integer("max_users");
    table.integer("sms_credits").notNullable().defaultTo(0);
    table.integer("retention_days").notNullable().defaultTo(90);
    table
      .specificType("feature_keys", "text[]")
      .notNullable()
      .defaultTo(knex.raw("'{}'::text[]"));
    table.boolean("is_active").notNullable().defaultTo(true);
    table
      .timestamp("created_at", { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
    table
      .timestamp("updated_at", { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
  });
  await knex.raw("CREATE UNIQUE INDEX plans_name_uidx ON plans (lower(name))");
  await knex.raw(
    "ALTER TABLE plans ADD CONSTRAINT plans_industry_check CHECK (industry IS NULL OR industry IN ('SCHOOL', 'SHUTTLE', 'FLEET'))",
  );
  await knex.raw(
    `ALTER TABLE plans ADD CONSTRAINT plans_limits_check CHECK (
      (max_sites IS NULL OR max_sites >= 0) AND (max_vehicles IS NULL OR max_vehicles >= 0)
      AND (max_passengers IS NULL OR max_passengers >= 0) AND (max_users IS NULL OR max_users >= 1)
      AND sms_credits >= 0 AND retention_days >= 1)`,
  );
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("plans");
}
