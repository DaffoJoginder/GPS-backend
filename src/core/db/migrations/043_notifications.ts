import type { Knex } from "knex";

/**
 * The in-app inbox. A row carries an event code and parameters, never
 * display text: the frontend renders it in the reader's language.
 * (user_id, dedupe_key) is unique, so fanning the same alert out twice
 * (a retried transaction) gives each user one notification.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("notifications", (table) => {
    table.uuid("id").primary().defaultTo(knex.raw("gen_random_uuid()"));
    table
      .uuid("organization_id")
      .notNullable()
      .references("id")
      .inTable("organizations")
      .onDelete("CASCADE");
    table.uuid("user_id").notNullable();
    table.text("event_code").notNullable();
    table.text("severity").notNullable();
    table.jsonb("params").notNullable().defaultTo("{}");
    table.uuid("alert_id");
    table.text("dedupe_key").notNullable();
    table.timestamp("read_at", { useTz: true });
    table
      .timestamp("created_at", { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
    table
      .foreign(["organization_id", "user_id"])
      .references(["organization_id", "id"])
      .inTable("users")
      .onDelete("CASCADE");
    table
      .foreign(["organization_id", "alert_id"])
      .references(["organization_id", "id"])
      .inTable("alerts")
      .onDelete("CASCADE");
    table.unique(["user_id", "dedupe_key"]);
    table.index(["user_id", "created_at"]);
  });
  await knex.raw(
    "CREATE INDEX notifications_unread_idx ON notifications (user_id) WHERE read_at IS NULL",
  );
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("notifications");
}
