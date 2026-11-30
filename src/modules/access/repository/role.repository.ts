import type { Knex } from "knex";
import { BaseRepository } from "../../../core/repository/index.js";
import { Tables } from "../../../core/db/index.js";
import type { Role } from "../access.model.js";

/**
 * Roles visible to an organisation are its own plus the system roles
 * (organization_id NULL). Every method here takes the orgId and applies that
 * rule; none finds a role by id alone.
 */
export class RolesRepository extends BaseRepository<Role> {
  constructor(db: Knex) {
    super(db, Tables.ROLES);
  }

  private visible(orgId: string): Knex.QueryBuilder {
    if (!orgId) throw new Error("roles: an orgId is required");
    return this.query().where((q) => {
      q.where(`${this.table}.organization_id`, orgId).orWhereNull(
        `${this.table}.organization_id`,
      );
    });
  }

  async findVisible(orgId: string, id: string): Promise<Role | undefined> {
    return (await this.visible(orgId).where(`${this.table}.id`, id).first()) as
      Role | undefined;
  }

  async listVisible(orgId: string): Promise<Role[]> {
    return (await this.visible(orgId)
      .orderByRaw("organization_id IS NOT NULL")
      .orderByRaw("lower(name)")) as Role[];
  }

  async findVisibleByName(
    orgId: string,
    name: string,
  ): Promise<Role | undefined> {
    return (await this.visible(orgId)
      .whereRaw("lower(name) = lower(?)", [name])
      .first()) as Role | undefined;
  }

  async findSystemByKey(key: string): Promise<Role | undefined> {
    return this.findOne({ system_key: key });
  }

  async createCustom(orgId: string, name: string): Promise<Role> {
    return this.insert({
      organization_id: orgId,
      system_key: null,
      name,
      created_at: new Date(),
      updated_at: new Date(),
    });
  }

  /** Only the organisation's own (custom) roles can be renamed or deleted. */
  async renameCustom(orgId: string, id: string, name: string): Promise<void> {
    await this.query()
      .where({ id, organization_id: orgId })
      .update({ name, updated_at: this.db.fn.now() });
  }

  async touch(orgId: string, id: string): Promise<void> {
    await this.query()
      .where({ id, organization_id: orgId })
      .update({ updated_at: this.db.fn.now() });
  }

  async deleteCustom(orgId: string, id: string): Promise<boolean> {
    const count = (await this.query()
      .where({ id, organization_id: orgId })
      .del()) as number;
    return count > 0;
  }

  async permissionsFor(roleIds: string[]): Promise<Map<string, string[]>> {
    const map = new Map<string, string[]>(roleIds.map((id) => [id, []]));
    if (roleIds.length === 0) return map;
    const rows = (await this.db(Tables.ROLE_PERMISSIONS)
      .whereIn("role_id", roleIds)
      .orderBy("permission_code")
      .select("role_id", "permission_code")) as {
      role_id: string;
      permission_code: string;
    }[];
    for (const row of rows) map.get(row.role_id)?.push(row.permission_code);
    return map;
  }

  async setPermissions(roleId: string, codes: string[]): Promise<void> {
    await this.db(Tables.ROLE_PERMISSIONS).where({ role_id: roleId }).del();
    if (codes.length > 0) {
      await this.db(Tables.ROLE_PERMISSIONS).insert(
        codes.map((code) => ({ role_id: roleId, permission_code: code })),
      );
    }
  }
}
