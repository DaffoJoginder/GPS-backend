import type { Knex } from "knex";

/**
 * The outbox for SMS, email and push. Rows are written in the same
 * transaction as the alert they announce, then a delivery worker claims
 * them (FOR UPDATE SKIP LOCKED, a lease in locked_until), sends through the
 * core/sms, core/mail or core/push provider and records the outcome:
 * SENT (provider_message_id), or back to PENDING with a backoff until
 * max_attempts, then FAILED. The SMS status webhook moves SENT on to
 * DELIVERED/FAILED. The recipient's phone/email/tokens are read at send
 * time, so no copy of them is kept here; last_error is an error class,
 * never message text.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("notification_deliveries", (table) => {
    table.uuid("id").primary().defaultTo(knex.raw("gen_random_uuid()"));
    table
      .uuid("organization_id")
      .notNullable()
      .references("id")
      .inTable("organizations")
      .onDelete("CASCADE");
    table.uuid("user_id").notNullable();
    table.uuid("alert_id");
    table.text("channel").notNullable();
    table.text("event_code").notNullable();
    table.text("language").notNullable().defaultTo("en");
    table.jsonb("params").notNullable().defaultTo("{}");
    table.text("dedupe_key").notNullable();
    table.text("status").notNullable().defaultTo("PENDING");
    table.integer("attempts").notNullable().defaultTo(0);
    table.integer("max_attempts").notNullable().defaultTo(5);
    table
      .timestamp("next_attempt_at", { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
    table.timestamp("locked_until", { useTz: true });
    table.text("last_error");
    table.text("provider_message_id");
    table.timestamp("sent_at", { useTz: true });
    table.timestamp("delivered_at", { useTz: true });
    table
      .timestamp("created_at", { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
    table
      .timestamp("updated_at", { useTz: true })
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
    table.unique(["user_id", "channel", "dedupe_key"]);
  });
  await knex.raw(`ALTER TABLE notification_deliveries
    ADD CONSTRAINT notification_deliveries_channel_check CHECK (channel IN ('SMS','EMAIL','PUSH')),
    ADD CONSTRAINT notification_deliveries_status_check CHECK (status IN ('PENDING','SENDING','SENT','DELIVERED','FAILED','SKIPPED'))`);
  await knex.raw(
    "CREATE INDEX notification_deliveries_due_idx ON notification_deliveries (next_attempt_at) WHERE status IN ('PENDING','SENDING')",
  );
  await knex.raw(
    "CREATE UNIQUE INDEX notification_deliveries_provider_uidx ON notification_deliveries (channel, provider_message_id) WHERE provider_message_id IS NOT NULL",
  );
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("notification_deliveries");
}
