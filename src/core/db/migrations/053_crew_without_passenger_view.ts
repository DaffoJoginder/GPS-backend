import type { Knex } from "knex";

/**
 * Drivers and attendants no longer hold `passenger.view`. With it (and the
 * usual org-wide assignment) a driver could open the passenger directory and
 * read every rider and every guardian's phone number. Crew still see their
 * own trip's roster: the field API needs only `trip.view.own`.
 *
 * Only the system roles change. An organisation's own roles cloned from them
 * keep whatever the organisation gave them.
 */
const CREW_ROLES = ["driver", "attendant"];

function crewRoleIds(knex: Knex) {
  return knex("roles")
    .select("id")
    .whereIn("system_key", CREW_ROLES)
    .whereNull("organization_id");
}

export async function up(knex: Knex): Promise<void> {
  await knex("role_permissions")
    .whereIn("role_id", crewRoleIds(knex))
    .where("permission_code", "passenger.view")
    .del();
}

export async function down(knex: Knex): Promise<void> {
  const roles = await crewRoleIds(knex);
  if (roles.length === 0) return;
  await knex("role_permissions")
    .insert(
      roles.map(({ id }: { id: string }) => ({
        role_id: id,
        permission_code: "passenger.view",
      })),
    )
    .onConflict(["role_id", "permission_code"])
    .ignore();
}
