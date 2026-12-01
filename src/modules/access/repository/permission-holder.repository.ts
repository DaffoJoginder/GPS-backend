import type { Knex } from "knex";
import type { Recipient } from "../permission-holders.js";
import { Tables } from "../../../core/db/index.js";

/** Active users holding a permission at a site through live role assignments (one organisation). */
export class PermissionHolderRepository {
  constructor(private readonly db: Knex) {}

  async holders(
    orgId: string,
    permission: string,
    siteId: string | null,
  ): Promise<Recipient[]> {
    const result = (await this.db.raw(
      `SELECT DISTINCT u.id, u.name, u.phone, u.email, u.preferred_language AS language
         FROM ${Tables.USERS} u
         JOIN ${Tables.USER_ROLES} ur ON ur.user_id = u.id AND ur.organization_id = u.organization_id
         JOIN ${Tables.ROLES} r ON r.id = ur.role_id AND (r.organization_id IS NULL OR r.organization_id = u.organization_id)
         JOIN ${Tables.ROLE_PERMISSIONS} rp ON rp.role_id = r.id AND rp.permission_code = :permission
        WHERE u.organization_id = :orgId AND u.status = 'ACTIVE'
          AND (ur.valid_from IS NULL OR ur.valid_from <= now())
          AND (ur.valid_until IS NULL OR ur.valid_until > now())
          AND (ur.scope = 'ORG' OR (CAST(:siteId AS uuid) IS NOT NULL AND EXISTS (
                SELECT 1 FROM ${Tables.USER_ROLE_SITES} s WHERE s.user_role_id = ur.id AND s.site_id = CAST(:siteId AS uuid))))
        ORDER BY u.id`,
      { orgId, permission, siteId },
    )) as { rows: Recipient[] };
    return result.rows;
  }
}
