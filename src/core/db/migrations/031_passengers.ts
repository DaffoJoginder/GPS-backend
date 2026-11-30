import type { Knex } from "knex";

/**
 * Riders (students at a school, employees on a shuttle). `external_id` is the
 * organisation's own number for the rider (admission number) and unique per
 * site, case-insensitively. Industry-specific attributes live in `profile`
 * (jsonb; the API accepts only the keys it knows — grade, section), so the
 * table stays generic and a new industry needs no migration. A rider who
 * leaves is kept with status LEFT (attendance history refers to them).
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("passengers", (table) => {
    table.uuid("id").primary().defaultTo(knex.raw("gen_random_uuid()"));
    table
      .uuid("organization_id")
      .notNullable()
      .references("id")
      .inTable("organizations")
      .onDelete("CASCADE");
    table.uuid("site_id").notNullable();
    table.text("external_id").notNullable();
    table.text("first_name").notNullable();
    table.text("last_name");
    table.text("photo_url");
    table.jsonb("profile").notNullable().defaultTo(knex.raw("'{}'::jsonb"));
    table.text("status").notNullable().defaultTo("ACTIVE");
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
    table.index(["organization_id", "site_id", "status"]);
  });
  await knex.raw(
    "CREATE UNIQUE INDEX passengers_site_external_uidx ON passengers (site_id, lower(external_id))",
  );
  await knex.raw(
    "CREATE INDEX passengers_grade_idx ON passengers (organization_id, (profile->>'grade'))",
  );
  await knex.raw(
    "ALTER TABLE passengers ADD CONSTRAINT passengers_status_check CHECK (status IN ('ACTIVE', 'INACTIVE', 'LEFT'))",
  );
  await knex.raw(
    "ALTER TABLE passengers ADD CONSTRAINT passengers_profile_check CHECK (jsonb_typeof(profile) = 'object')",
  );
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("passengers");
}
