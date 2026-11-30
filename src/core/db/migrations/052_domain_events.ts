import type { Knex } from "knex";

/**
 * Domain events (transactional outbox, E1.1). A module inserts a row in the
 * same transaction as the change it announces (trip started, stop reached,
 * alert raised …), so a rollback never emits. The worker's dispatcher then:
 *  1. fans each new event out (`fanned_out_at` NULL → set, claimed with
 *     FOR UPDATE SKIP LOCKED) into one `domain_event_deliveries` row per
 *     subscriber registered for its type;
 *  2. claims due deliveries (SKIP LOCKED + a lease in `locked_until`), runs
 *     the subscriber, and marks the row DONE in the subscriber's own
 *     transaction — or back to PENDING with a backoff, or DEAD after
 *     max_attempts.
 * At least once per (event, subscriber); subscribers are idempotent by
 * event id. Retention deletes events whose deliveries are all DONE.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("domain_events", (table) => {
    table.uuid("id").primary().defaultTo(knex.raw("gen_random_uuid()"));
    table
      .uuid("organization_id")
      .notNullable()
      .references("id")
      .inTable("organizations")
      .onDelete("CASCADE");
    table.text("type").notNullable();
    table.smallint("version").notNullable().defaultTo(1);
    table.text("aggregate_type").notNullable();
    table.uuid("aggregate_id").notNullable();
    table.jsonb("payload").notNullable().defaultTo("{}");
    table.timestamp("occurred_at", { useTz: true }).notNullable();
    table
      .timestamp("created_at", { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
    table.timestamp("fanned_out_at", { useTz: true });
  });
  await knex.raw(
    "ALTER TABLE domain_events ADD CONSTRAINT domain_events_type_check CHECK (type ~ '^[a-z]+(\\.[a-z]+)+$' AND version > 0)",
  );
  await knex.raw(
    "CREATE INDEX domain_events_fanout_idx ON domain_events (created_at) WHERE fanned_out_at IS NULL",
  );
  await knex.raw(
    "CREATE INDEX domain_events_created_idx ON domain_events (created_at)",
  );
  await knex.raw(
    "CREATE INDEX domain_events_aggregate_idx ON domain_events (organization_id, aggregate_type, aggregate_id, occurred_at)",
  );

  await knex.schema.createTable("domain_event_deliveries", (table) => {
    table
      .uuid("event_id")
      .notNullable()
      .references("id")
      .inTable("domain_events")
      .onDelete("CASCADE");
    table.text("subscriber").notNullable();
    table.text("status").notNullable().defaultTo("PENDING");
    table.integer("attempts").notNullable().defaultTo(0);
    table.integer("max_attempts").notNullable().defaultTo(8);
    table
      .timestamp("next_attempt_at", { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
    table.timestamp("locked_until", { useTz: true });
    table.text("last_error");
    table.timestamp("completed_at", { useTz: true });
    table
      .timestamp("created_at", { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
    table
      .timestamp("updated_at", { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
    table.primary(["event_id", "subscriber"]);
  });
  await knex.raw(`ALTER TABLE domain_event_deliveries
    ADD CONSTRAINT domain_event_deliveries_status_check CHECK (status IN ('PENDING','PROCESSING','DONE','DEAD')),
    ADD CONSTRAINT domain_event_deliveries_attempts_check CHECK (attempts >= 0 AND max_attempts > 0)`);
  await knex.raw(
    "CREATE INDEX domain_event_deliveries_due_idx ON domain_event_deliveries (subscriber, next_attempt_at) WHERE status IN ('PENDING','PROCESSING')",
  );
  await knex.raw(
    "CREATE INDEX domain_event_deliveries_dead_idx ON domain_event_deliveries (subscriber) WHERE status = 'DEAD'",
  );
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("domain_event_deliveries");
  await knex.schema.dropTableIfExists("domain_events");
}
