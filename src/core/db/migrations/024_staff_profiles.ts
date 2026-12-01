import type { Knex } from "knex";

/**
 * Drivers and attendants. A staff profile stands on its own (many drivers
 * never sign in); `user_id` links it to the tenant account the person signs
 * in with (field app), at most one profile per account. Phone numbers are
 * unique per organisation.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("staff_profiles", (table) => {
    table.uuid("id").primary().defaultTo(knex.raw("gen_random_uuid()"));
    table
      .uuid("organization_id")
      .notNullable()
      .references("id")
      .inTable("organizations")
      .onDelete("CASCADE");
    table.uuid("site_id");
    table
      .uuid("user_id")
      .unique()
      .references("id")
      .inTable("users")
      .onDelete("SET NULL");
    table.text("kind").notNullable();
    table.text("name").notNullable();
    table.text("phone").notNullable();
    table.text("email");
    table.text("status").notNullable().defaultTo("ACTIVE");
    table.text("licence_number");
    table.date("licence_expiry");
    table.date("joining_date");
    table.text("emergency_contact_name");
    table.text("emergency_contact_phone");
    table
      .timestamp("created_at", { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
    table
      .timestamp("updated_at", { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
    table
      .foreign(["organization_id", "site_id"])
      .references(["organization_id", "id"])
      .inTable("sites");
    table.unique(["organization_id", "id"]);
    table.unique(["organization_id", "phone"]);
    table.index(["organization_id", "site_id"]);
  });
  await knex.raw(
    "ALTER TABLE staff_profiles ADD CONSTRAINT staff_profiles_kind_check CHECK (kind IN ('DRIVER', 'ATTENDANT'))",
  );
  await knex.raw(
    "ALTER TABLE staff_profiles ADD CONSTRAINT staff_profiles_status_check CHECK (status IN ('ACTIVE', 'INACTIVE'))",
  );
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("staff_profiles");
}
