import type { Knex } from "knex";

/**
 * A user's choice per (event, channel); no row = the event's default
 * (NOT-09, a stub in the old code). Some cells are locked on by the API
 * (critical alerts always reach the inbox).
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("notification_preferences", (table) => {
    table
      .uuid("organization_id")
      .notNullable()
      .references("id")
      .inTable("organizations")
      .onDelete("CASCADE");
    table.uuid("user_id").notNullable();
    table.text("event_code").notNullable();
    table.text("channel").notNullable();
    table.boolean("enabled").notNullable();
    table
      .timestamp("updated_at", { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
    table.primary(["user_id", "event_code", "channel"]);
    table
      .foreign(["organization_id", "user_id"])
      .references(["organization_id", "id"])
      .inTable("users")
      .onDelete("CASCADE");
  });
  await knex.raw(
    "ALTER TABLE notification_preferences ADD CONSTRAINT notification_preferences_channel_check CHECK (channel IN ('IN_APP','PUSH','SMS','EMAIL'))",
  );
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("notification_preferences");
}
