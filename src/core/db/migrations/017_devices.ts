import type { Knex } from "knex";

/**
 * GPS tracker inventory, owned by the platform. A device in stock belongs to
 * no organisation; allocation hands it to one (status ALLOCATED), and the
 * fleet module (Phase 4) installs it on a vehicle (INSTALLED). Deleting an
 * organisation that still holds devices is refused (RESTRICT), so a tracker
 * never silently vanishes from stock.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("devices", (table) => {
    table.uuid("id").primary().defaultTo(knex.raw("gen_random_uuid()"));
    table.text("imei").notNullable().unique();
    table.text("sim_number");
    table.text("protocol").notNullable();
    table.text("model").notNullable();
    table.text("status").notNullable().defaultTo("IN_STOCK");
    table
      .uuid("organization_id")
      .references("id")
      .inTable("organizations")
      .onDelete("RESTRICT");
    table.timestamp("allocated_at", { useTz: true });
    table
      .timestamp("created_at", { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
    table
      .timestamp("updated_at", { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
    table.index(["organization_id"]);
    table.index(["status"]);
  });
  await knex.raw(
    "ALTER TABLE devices ADD CONSTRAINT devices_imei_check CHECK (imei ~ '^[0-9]{15}$')",
  );
  await knex.raw(
    "ALTER TABLE devices ADD CONSTRAINT devices_protocol_check CHECK (protocol IN ('GT06N', 'ZHONGXUN', 'G17'))",
  );
  await knex.raw(
    "ALTER TABLE devices ADD CONSTRAINT devices_status_check CHECK (status IN ('IN_STOCK', 'ALLOCATED', 'INSTALLED', 'FAULTY', 'RETIRED'))",
  );
  // Allocated/installed devices name their organisation; stock never does.
  await knex.raw(
    `ALTER TABLE devices ADD CONSTRAINT devices_org_check CHECK (
      (status IN ('ALLOCATED', 'INSTALLED') AND organization_id IS NOT NULL)
      OR (status = 'IN_STOCK' AND organization_id IS NULL)
      OR status IN ('FAULTY', 'RETIRED'))`,
  );
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("devices");
}
