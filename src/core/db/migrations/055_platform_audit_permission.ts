import type { Knex } from "knex";

/**
 * The platform audit log is Super Admin only: `platform.audit.view` joins
 * every existing SA's permissions (new SAs get it from
 * PLATFORM_ROLE_PERMISSIONS). Other platform roles never hold it.
 */
const CODE = "platform.audit.view";

export async function up(knex: Knex): Promise<void> {
  await knex.raw(
    "UPDATE platform_users SET permissions = array_append(permissions, ?) WHERE role = 'SA' AND NOT (? = ANY(permissions))",
    [CODE, CODE],
  );
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw(
    "UPDATE platform_users SET permissions = array_remove(permissions, ?) WHERE ? = ANY(permissions)",
    [CODE, CODE],
  );
}
