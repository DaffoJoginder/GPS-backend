import type { Knex } from "knex";

/**
 * Bodies for the channels the server renders (SMS, EMAIL, PUSH); the in-app
 * inbox is rendered by the frontend from event code + params. A row with
 * organization_id NULL is the system template; an organisation's row for
 * the same (event, channel, language) overrides it. Placeholders are
 * {{name}} from the event's variable list (checked by the API on save).
 */
const SYSTEM: [string, string, string | null, string][] = [];
for (const [event, label] of [
  ["ALERT_CRITICAL", "CRITICAL"],
  ["ALERT_WARNING", "Warning"],
  ["ALERT_INFO", "Info"],
] as const) {
  SYSTEM.push(
    [
      event,
      "SMS",
      null,
      `BusTrack ${label}: {{type}} on {{vehicle}} at {{time}}. {{site}}`,
    ],
    [event, "PUSH", `${label}: {{type}}`, "{{vehicle}} at {{time}} ({{site}})"],
    [
      event,
      "EMAIL",
      `[BusTrack] ${label} alert: {{type}} on {{vehicle}}`,
      "Alert: {{type}}\nVehicle: {{vehicle}}\nSite: {{site}}\nRoute: {{route}}\nTime: {{time}}\n\nOpen BusTrack to acknowledge it.",
    ],
  );
}

export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("notification_templates", (table) => {
    table.uuid("id").primary().defaultTo(knex.raw("gen_random_uuid()"));
    table
      .uuid("organization_id")
      .references("id")
      .inTable("organizations")
      .onDelete("CASCADE");
    table.text("event_code").notNullable();
    table.text("channel").notNullable();
    table.text("language").notNullable();
    table.text("subject");
    table.text("body").notNullable();
    table.uuid("updated_by");
    table
      .timestamp("created_at", { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
    table
      .timestamp("updated_at", { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
  });
  await knex.raw(
    "ALTER TABLE notification_templates ADD CONSTRAINT notification_templates_channel_check CHECK (channel IN ('SMS','EMAIL','PUSH'))",
  );
  await knex.raw(
    "CREATE UNIQUE INDEX notification_templates_system_uidx ON notification_templates (event_code, channel, language) WHERE organization_id IS NULL",
  );
  await knex.raw(
    "CREATE UNIQUE INDEX notification_templates_org_uidx ON notification_templates (organization_id, event_code, channel, language) WHERE organization_id IS NOT NULL",
  );
  await knex("notification_templates").insert(
    SYSTEM.map(([event_code, channel, subject, body]) => ({
      event_code,
      channel,
      language: "en",
      subject,
      body,
    })),
  );
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("notification_templates");
}
