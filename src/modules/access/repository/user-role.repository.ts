import type { Knex } from "knex";
import { TenantRepository } from "../../../core/repository/index.js";
import { Tables } from "../../../core/db/index.js";
import type {
  AssignmentRow,
  LiveGrantRow,
  NewAssignment,
  UserRole,
} from "../access.model.js";

const SITE_IDS = `COALESCE((SELECT array_agg(s.site_id::text ORDER BY s.site_id)
  FROM ${Tables.USER_ROLE_SITES} s WHERE s.user_role_id = ${Tables.USER_ROLES}.id), '{}'::text[])`;

export class UserRolesRepository extends TenantRepository<UserRole> {
  constructor(db: Knex) {
    super(db, Tables.USER_ROLES);
  }

  private live(query: Knex.QueryBuilder): Knex.QueryBuilder {
    const t = this.table;
    return query
      .where((q) =>
        q
          .whereNull(`${t}.valid_from`)
          .orWhere(`${t}.valid_from`, "<=", this.db.fn.now()),
      )
      .where((q) =>
        q
          .whereNull(`${t}.valid_until`)
          .orWhere(`${t}.valid_until`, ">", this.db.fn.now()),
      );
  }

  /**
   * What the user's assignments grant right now: expired or not-yet-started
   * assignments are filtered out in SQL, so a time-limited role stops
   * counting the moment it ends (no cached fallback).
   */
  async liveGrants(orgId: string, userId: string): Promise<LiveGrantRow[]> {
    const t = this.table;
    return (await this.live(this.scoped(orgId).where(`${t}.user_id`, userId))
      .join(Tables.ROLES, `${Tables.ROLES}.id`, `${t}.role_id`)
      .where((q) =>
        q
          .whereNull(`${Tables.ROLES}.organization_id`)
          .orWhere(`${Tables.ROLES}.organization_id`, orgId),
      )
      .select(
        `${t}.scope`,
        this.db.raw(`${SITE_IDS} AS site_ids`),
        this.db.raw(
          `COALESCE((SELECT array_agg(rp.permission_code) FROM ${Tables.ROLE_PERMISSIONS} rp
            WHERE rp.role_id = ${t}.role_id), '{}'::text[]) AS permissions`,
        ),
      )) as LiveGrantRow[];
  }

  /** Every assignment (live or not) of these users, with role name and sites. */
  async assignmentsFor(
    orgId: string,
    userIds: string[],
  ): Promise<AssignmentRow[]> {
    if (userIds.length === 0) return [];
    const t = this.table;
    return (await this.scoped(orgId)
      .whereIn(`${t}.user_id`, userIds)
      .join(Tables.ROLES, `${Tables.ROLES}.id`, `${t}.role_id`)
      .orderBy(`${t}.created_at`)
      .select(
        `${t}.*`,
        `${Tables.ROLES}.name as role_name`,
        `${Tables.ROLES}.system_key`,
        this.db.raw(`${SITE_IDS} AS site_ids`),
      )) as AssignmentRow[];
  }

  /** Replaces all of a user's assignments; call inside a transaction. */
  async replaceForUser(
    orgId: string,
    userId: string,
    assignments: NewAssignment[],
  ): Promise<void> {
    await this.scoped(orgId).where({ user_id: userId }).del();
    for (const a of assignments) {
      const row = await this.insert(orgId, {
        user_id: userId,
        role_id: a.roleId,
        scope: a.scope,
        valid_from: a.validFrom,
        valid_until: a.validUntil,
        created_at: new Date(),
      });
      if (a.scope === "SITE" && a.siteIds.length > 0) {
        await this.db(Tables.USER_ROLE_SITES).insert(
          a.siteIds.map((siteId) => ({
            user_role_id: row.id,
            site_id: siteId,
          })),
        );
      }
    }
  }

  async countUsersWithRole(orgId: string, roleId: string): Promise<number> {
    const [row] = (await this.scoped(orgId)
      .where({ role_id: roleId })
      .countDistinct({ count: "user_id" })) as { count: string }[];
    return Number(row?.count ?? 0);
  }

  async assignedCounts(
    orgId: string,
    roleIds: string[],
  ): Promise<Map<string, number>> {
    const map = new Map<string, number>(roleIds.map((id) => [id, 0]));
    if (roleIds.length === 0) return map;
    const rows = (await this.scoped(orgId)
      .whereIn("role_id", roleIds)
      .groupBy("role_id")
      .select("role_id")
      .countDistinct({ count: "user_id" })) as {
      role_id: string;
      count: string;
    }[];
    for (const row of rows) map.set(row.role_id, Number(row.count));
    return map;
  }

  /** Active users holding a live, ORG-scoped assignment of `roleId` (the Org Admin guard). */
  async activeHolders(orgId: string, roleId: string): Promise<string[]> {
    const t = this.table;
    const rows = (await this.live(this.scoped(orgId))
      .join(Tables.USERS, `${Tables.USERS}.id`, `${t}.user_id`)
      .where(`${t}.role_id`, roleId)
      .where(`${t}.scope`, "ORG")
      .where(`${Tables.USERS}.status`, "ACTIVE")
      .distinct(`${t}.user_id`)) as { user_id: string }[];
    return rows.map((row) => row.user_id);
  }
}
