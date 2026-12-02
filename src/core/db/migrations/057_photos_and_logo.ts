import type { Knex } from "knex";

/**
 * Rider and staff photos and the organisation logo as uploaded files
 * (`files`, purpose PASSENGER_PHOTO / STAFF_PHOTO / ORG_LOGO). Composite
 * (organization_id, id) foreign keys keep every reference inside its own
 * organisation; deleting a file clears the reference only.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.raw(
    "ALTER TABLE files ADD CONSTRAINT files_org_id_unique UNIQUE (organization_id, id)",
  );
  await knex.schema.alterTable("passengers", (table) => {
    table.uuid("photo_file_id");
  });
  await knex.schema.alterTable("staff_profiles", (table) => {
    table.uuid("photo_file_id");
  });
  await knex.schema.alterTable("organizations", (table) => {
    table.uuid("logo_file_id");
  });
  await knex.raw(`
    ALTER TABLE passengers ADD CONSTRAINT passengers_photo_file_fk
      FOREIGN KEY (organization_id, photo_file_id) REFERENCES files (organization_id, id)
      ON DELETE SET NULL (photo_file_id)`);
  await knex.raw(`
    ALTER TABLE staff_profiles ADD CONSTRAINT staff_profiles_photo_file_fk
      FOREIGN KEY (organization_id, photo_file_id) REFERENCES files (organization_id, id)
      ON DELETE SET NULL (photo_file_id)`);
  await knex.raw(`
    ALTER TABLE organizations ADD CONSTRAINT organizations_logo_file_fk
      FOREIGN KEY (id, logo_file_id) REFERENCES files (organization_id, id)
      ON DELETE SET NULL (logo_file_id)`);
}

export async function down(knex: Knex): Promise<void> {
  // Dropping a column drops its foreign key with it.
  await knex.schema.alterTable("organizations", (table) => {
    table.dropColumn("logo_file_id");
  });
  await knex.schema.alterTable("staff_profiles", (table) => {
    table.dropColumn("photo_file_id");
  });
  await knex.schema.alterTable("passengers", (table) => {
    table.dropColumn("photo_file_id");
  });
  await knex.raw("ALTER TABLE files DROP CONSTRAINT files_org_id_unique");
}
