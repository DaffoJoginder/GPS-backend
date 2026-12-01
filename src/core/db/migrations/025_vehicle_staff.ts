import type { Knex } from "knex";

/** Which staff crew a vehicle (PRIMARY or BACKUP), for a date range; both ends in the same organisation. */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("vehicle_staff", (table) => {
    table.uuid("id").primary().defaultTo(knex.raw("gen_random_uuid()"));
    table
      .uuid("organization_id")
      .notNullable()
      .references("id")
      .inTable("organizations")
      .onDelete("CASCADE");
    table.uuid("vehicle_id").notNullable();
    table.uuid("staff_id").notNullable();
    table.text("role").notNullable();
    table.date("valid_from").notNullable();
    table.date("valid_to");
    table
      .timestamp("created_at", { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
    table
      .foreign(["organization_id", "vehicle_id"])
      .references(["organization_id", "id"])
      .inTable("vehicles")
      .onDelete("CASCADE");
    table
      .foreign(["organization_id", "staff_id"])
      .references(["organization_id", "id"])
      .inTable("staff_profiles")
      .onDelete("CASCADE");
    table.unique(["vehicle_id", "staff_id"]);
    table.index(["staff_id"]);
  });
  await knex.raw(
    "ALTER TABLE vehicle_staff ADD CONSTRAINT vehicle_staff_role_check CHECK (role IN ('PRIMARY', 'BACKUP'))",
  );
  await knex.raw(
    "ALTER TABLE vehicle_staff ADD CONSTRAINT vehicle_staff_period_check CHECK (valid_to IS NULL OR valid_to >= valid_from)",
  );
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("vehicle_staff");
}
