import type { Knex } from "knex";

/**
 * Guardians are tenant users (persona rider, signing in by OTP) linked to the
 * passengers they look after. Siblings share one guardian account. At most
 * one primary guardian per passenger. users gets UNIQUE (organization_id, id)
 * so the link can't join a passenger to another organisation's user.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.raw(
    "ALTER TABLE users ADD CONSTRAINT users_org_id_key UNIQUE (organization_id, id)",
  );
  await knex.schema.createTable("passenger_guardians", (table) => {
    table.uuid("id").primary().defaultTo(knex.raw("gen_random_uuid()"));
    table
      .uuid("organization_id")
      .notNullable()
      .references("id")
      .inTable("organizations")
      .onDelete("CASCADE");
    table.uuid("passenger_id").notNullable();
    table.uuid("user_id").notNullable();
    table.text("relation").notNullable();
    table.boolean("is_primary").notNullable().defaultTo(false);
    table.boolean("receives_alerts").notNullable().defaultTo(true);
    table
      .timestamp("created_at", { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
    table
      .foreign(["organization_id", "passenger_id"])
      .references(["organization_id", "id"])
      .inTable("passengers")
      .onDelete("CASCADE");
    table
      .foreign(["organization_id", "user_id"])
      .references(["organization_id", "id"])
      .inTable("users")
      .onDelete("CASCADE");
    table.unique(["passenger_id", "user_id"]);
    table.index(["user_id"]);
  });
  await knex.raw(
    "CREATE UNIQUE INDEX passenger_guardians_primary_uidx ON passenger_guardians (passenger_id) WHERE is_primary",
  );
  await knex.raw(
    "ALTER TABLE passenger_guardians ADD CONSTRAINT passenger_guardians_relation_check CHECK (relation IN ('FATHER', 'MOTHER', 'GUARDIAN', 'OTHER'))",
  );
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("passenger_guardians");
  await knex.raw("ALTER TABLE users DROP CONSTRAINT users_org_id_key");
}
