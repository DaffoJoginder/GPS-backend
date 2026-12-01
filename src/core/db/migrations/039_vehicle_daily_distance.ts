import type { Knex } from "knex";

/**
 * Distance driven per vehicle per day, the day being the organisation's local
 * date (organizations.timezone) — the old table used the UTC date, so in IST
 * everything between 00:00 and 05:30 counted on the previous day. Summed from
 * consecutive accepted live GPS fixes.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("vehicle_daily_distance", (table) => {
    table.uuid("vehicle_id").notNullable();
    table.date("day").notNullable();
    table
      .uuid("organization_id")
      .notNullable()
      .references("id")
      .inTable("organizations")
      .onDelete("CASCADE");
    table.double("distance_m").notNullable().defaultTo(0);
    table
      .timestamp("updated_at", { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
    table.primary(["vehicle_id", "day"]);
    table
      .foreign(["organization_id", "vehicle_id"])
      .references(["organization_id", "id"])
      .inTable("vehicles")
      .onDelete("CASCADE");
  });
  await knex.raw(
    "ALTER TABLE vehicle_daily_distance ADD CONSTRAINT vehicle_daily_distance_check CHECK (distance_m >= 0)",
  );
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("vehicle_daily_distance");
}
