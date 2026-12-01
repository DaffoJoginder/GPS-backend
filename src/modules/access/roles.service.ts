import { auditActor } from "../../core/audit/index.js";
import {
  SYSTEM_ROLE_NAMES,
  TENANT_PERMISSIONS,
  getActorOrgId,
  grantFor,
  type Actor,
} from "../../core/authorization/index.js";
import { HttpError } from "../../core/http/index.js";
import type { TransactionRunner } from "../../core/repository/index.js";
import { MessageKey } from "../../i18n/message-keys.js";
import type { Role } from "./access.model.js";
import type { AccessRepos } from "./access.repos.js";
import type { CreateRoleBody, UpdateRoleBody } from "./access.validation.js";

export interface RoleView {
  id: string;
  name: string;
  isSystem: boolean;
  systemKey: string | null;
  permissionCodes: string[];
  assignedUserCount: number;
}

const SYSTEM_NAMES = new Set(
  Object.values(SYSTEM_ROLE_NAMES).map((n) => n.toLowerCase()),
);

/** System roles (read-only, cloneable) and the organisation's custom roles. */
export class RolesService {
  constructor(
    private readonly repos: AccessRepos,
    private readonly transaction: TransactionRunner<AccessRepos>,
  ) {}

  private async toViews(orgId: string, roles: Role[]): Promise<RoleView[]> {
    const ids = roles.map((r) => r.id);
    const permissions = await this.repos.roles.permissionsFor(ids);
    const counts = await this.repos.userRoles.assignedCounts(orgId, ids);
    return roles.map((role) => ({
      id: role.id,
      name: role.name,
      isSystem: role.organization_id === null,
      systemKey: role.system_key,
      permissionCodes: permissions.get(role.id) ?? [],
      assignedUserCount: counts.get(role.id) ?? 0,
    }));
  }

  private async loadVisible(orgId: string, id: string): Promise<Role> {
    const role = await this.repos.roles.findVisible(orgId, id);
    if (!role) throw new HttpError(404, MessageKey.ACCESS_ROLE_NOT_FOUND);
    return role;
  }

  /**
   * Editing a role changes what everyone holding it can do, wherever they
   * hold it, so role management needs role.manage organisation-wide.
   */
  private assertOrgWideManager(actor: Actor): void {
    if (grantFor(actor, "role.manage").scope !== "ORG") {
      throw new HttpError(403, MessageKey.ACCESS_SCOPE_OUT_OF_BOUNDS);
    }
  }

  /** Known codes only, and none the actor doesn't hold (no privilege escalation). */
  private async assertGrantable(
    actor: Actor,
    codes: string[],
  ): Promise<string[]> {
    const unique = [...new Set(codes)];
    const known = await this.repos.permissions.existingCodes(unique);
    const unknown = unique.filter((code) => !known.has(code));
    if (unknown.length > 0) {
      throw new HttpError(400, MessageKey.ACCESS_UNKNOWN_PERMISSION, {
        unknown,
      });
    }
    const escalating = unique.filter((code) => !actor.permissions.has(code));
    if (escalating.length > 0) {
      throw new HttpError(403, MessageKey.ACCESS_PRIVILEGE_ESCALATION, {
        escalating,
      });
    }
    return unique.sort();
  }

  private async assertNameAvailable(
    orgId: string,
    name: string,
    exceptId?: string,
  ) {
    const existing = await this.repos.roles.findVisibleByName(orgId, name);
    if (
      SYSTEM_NAMES.has(name.toLowerCase()) ||
      (existing && existing.id !== exceptId)
    ) {
      throw new HttpError(409, MessageKey.ACCESS_ROLE_NAME_TAKEN);
    }
  }

  async list(actor: Actor): Promise<RoleView[]> {
    const orgId = getActorOrgId(actor);
    return this.toViews(orgId, await this.repos.roles.listVisible(orgId));
  }

  async detail(actor: Actor, id: string): Promise<RoleView> {
    const orgId = getActorOrgId(actor);
    const [view] = await this.toViews(orgId, [
      await this.loadVisible(orgId, id),
    ]);
    return view;
  }

  async create(actor: Actor, body: CreateRoleBody): Promise<RoleView> {
    const orgId = getActorOrgId(actor);
    this.assertOrgWideManager(actor);
    const codes = await this.assertGrantable(actor, body.permissionCodes);
    await this.assertNameAvailable(orgId, body.name);
    const role = await this.transaction(async (repos) => {
      const created = await repos.roles.createCustom(orgId, body.name);
      await repos.roles.setPermissions(created.id, codes);
      await repos.auth.audit.record({
        orgId,
        actor: auditActor(actor),
        action: "ROLE_CREATED",
        entityType: "role",
        entityId: created.id,
        data: { name: body.name, permissions: codes },
      });
      return created;
    });
    return this.detail(actor, role.id);
  }

  async clone(actor: Actor, id: string, name: string): Promise<RoleView> {
    const orgId = getActorOrgId(actor);
    const source = await this.loadVisible(orgId, id);
    const codes =
      (await this.repos.roles.permissionsFor([source.id])).get(source.id) ?? [];
    return this.create(actor, { name, permissionCodes: codes });
  }

  async update(
    actor: Actor,
    id: string,
    body: UpdateRoleBody,
  ): Promise<RoleView> {
    const orgId = getActorOrgId(actor);
    this.assertOrgWideManager(actor);
    const role = await this.loadVisible(orgId, id);
    if (role.organization_id === null) {
      throw new HttpError(403, MessageKey.ACCESS_ROLE_SYSTEM_READONLY);
    }
    const codes = body.permissionCodes
      ? await this.assertGrantable(actor, body.permissionCodes)
      : undefined;
    if (body.name && body.name !== role.name) {
      await this.assertNameAvailable(orgId, body.name, role.id);
    }
    await this.transaction(async (repos) => {
      if (body.name && body.name !== role.name) {
        await repos.roles.renameCustom(orgId, role.id, body.name);
      }
      if (codes) {
        await repos.roles.setPermissions(role.id, codes);
        await repos.roles.touch(orgId, role.id);
      }
      await repos.auth.audit.record({
        orgId,
        actor: auditActor(actor),
        action: "ROLE_UPDATED",
        entityType: "role",
        entityId: role.id,
        data: {
          ...(body.name && body.name !== role.name
            ? { name: { from: role.name, to: body.name } }
            : {}),
          ...(codes ? { permissions: codes } : {}),
        },
      });
    });
    return this.detail(actor, role.id);
  }

  /** Blocked while anyone holds the role; the UI asks for reassignment first. */
  async remove(actor: Actor, id: string): Promise<void> {
    const orgId = getActorOrgId(actor);
    this.assertOrgWideManager(actor);
    const role = await this.loadVisible(orgId, id);
    if (role.organization_id === null) {
      throw new HttpError(403, MessageKey.ACCESS_ROLE_SYSTEM_READONLY);
    }
    const assigned = await this.repos.userRoles.countUsersWithRole(
      orgId,
      role.id,
    );
    if (assigned > 0) {
      throw new HttpError(409, MessageKey.ACCESS_ROLE_IN_USE, {
        assignedUserCount: assigned,
      });
    }
    await this.transaction(async (repos) => {
      await repos.roles.deleteCustom(orgId, role.id);
      await repos.auth.audit.record({
        orgId,
        actor: auditActor(actor),
        action: "ROLE_DELETED",
        entityType: "role",
        entityId: role.id,
        data: { name: role.name },
      });
    });
  }

  async permissionCatalogue(): Promise<
    { code: string; module: string; featureKey: string | null }[]
  > {
    const order = new Map<string, number>(
      TENANT_PERMISSIONS.map((code, i) => [code, i]),
    );
    const rows = await this.repos.permissions.listAll();
    rows.sort(
      (x, y) => (order.get(x.code) ?? 999) - (order.get(y.code) ?? 999),
    );
    return rows.map((row) => ({
      code: row.code,
      module: row.module,
      featureKey: row.feature_key,
    }));
  }
}
