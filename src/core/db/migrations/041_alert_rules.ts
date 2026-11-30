import type { Knex } from "knex";

/**
 * Alert rules (ALR-08, a stub in the old code): how the alert engine treats
 * one alert type, organisation-wide (site_id NULL) or for one site. A site
 * rule wins over the org rule, which wins over the built-in defaults
 * (modules/alert/alert-types.ts). threshold is km/h for OVERSPEED (NULL =
 * the site's overspeed-limit setting) and percent for LOW_BATTERY;
 * duration_seconds is the sustained time for OVERSPEED and the silence for
 * DEVICE_OFFLINE. Recipients are the users holding alert.view at the
 * alert's site (no role list); notify_guardians adds the guardians of the
 * riders of the affected trip for the types that allow it.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("alert_rules", (table) => {
    table.uuid("id").primary().defaultTo(knex.raw("gen_random_uuid()"));
    table
      .uuid("organization_id")
      .notNullable()
      .references("id")
      .inTable("organizations")
      .onDelete("CASCADE");
    table.uuid("site_id");
    table.text("type").notNullable();
    table.boolean("enabled").notNullable().defaultTo(true);
    table.integer("threshold");
    table.integer("duration_seconds");
    table.integer("cooldown_seconds").notNullable().defaultTo(300);
    table.text("severity");
    table
      .specificType("channels", "text[]")
      .notNullable()
      .defaultTo(knex.raw("'{IN_APP}'::text[]"));
    table.boolean("notify_guardians").notNullable().defaultTo(false);
    table.uuid("updated_by");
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
      .inTable("sites")
      .onDelete("CASCADE");
  });
  await knex.raw(`ALTER TABLE alert_rules
    ADD CONSTRAINT alert_rules_type_check CHECK (type IN ('OVERSPEED','SOS','DEVICE_OFFLINE','POWER_CUT','LOW_BATTERY','TAMPER','GEOFENCE_ENTER','GEOFENCE_EXIT')),
    ADD CONSTRAINT alert_rules_severity_check CHECK (severity IS NULL OR severity IN ('INFO','WARNING','CRITICAL')),
    ADD CONSTRAINT alert_rules_cooldown_check CHECK (cooldown_seconds BETWEEN 0 AND 86400),
    ADD CONSTRAINT alert_rules_channels_check CHECK (channels <@ ARRAY['IN_APP','PUSH','SMS','EMAIL']::text[])`);
  await knex.raw(
    "CREATE UNIQUE INDEX alert_rules_org_type_uidx ON alert_rules (organization_id, type) WHERE site_id IS NULL",
  );
  await knex.raw(
    "CREATE UNIQUE INDEX alert_rules_site_type_uidx ON alert_rules (organization_id, site_id, type) WHERE site_id IS NOT NULL",
  );
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("alert_rules");
}
