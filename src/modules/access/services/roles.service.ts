import { Inject, Injectable, Logger } from '@nestjs/common';
import { RbacErrorCodes } from '../../../common/constants/error-codes.js';
import { SYSTEM_ROLES } from '../../../common/constants/rbac.constants.js';
import { paginate, parseSort } from '../../../common/dto/pagination.dto.js';
import { AppError } from '../../../common/errors/app.error.js';
import type { AuthenticatedUser } from '../../../common/types/authenticated-user.js';
import type { CloneRoleDto } from '../dto/clone-role.dto.js';
import type { CreateRoleDto } from '../dto/create-role.dto.js';
import type { ListRolesDto } from '../dto/list-roles.dto.js';
import type { UpdateRoleDto } from '../dto/update-role.dto.js';
import { ACCESS_STORE, type AccessRole, type AccessStore } from '../persistence/access.store.js';
import { filterPermissionsByPlan } from '../utils/plan-feature.util.js';
import { assertRoleIsEditable, assertRoleNotAssigned } from '../utils/role.util.js';
import { assertNoPrivilegeEscalation } from '../utils/scope.util.js';
import { AbilityService } from './ability.service.js';

/** RBAC-02/03/04. */
@Injectable()
export class RolesService {
  private readonly logger = new Logger(RolesService.name);

  constructor(
    @Inject(ACCESS_STORE) private readonly store: AccessStore,
    private readonly abilities: AbilityService,
  ) {}

  async list(query: ListRolesDto, actor: AuthenticatedUser) {
    const orgId = this.requireOrg(actor);
    const { field, direction } = parseSort(query.sort, ['name', 'createdAt'], 'name');

    const { rows, total } = await this.store.listRolesForOrg({
      organizationId: orgId,
      q: query.q,
      sortField: field,
      sortDirection: direction,
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    });

    const counts = await this.store.countAssignedUsersByRoleIds(rows.map((r) => r.id));
    return paginate(
      rows.map((role) => this.toPublic(role, counts.get(role.id) ?? 0)),
      total,
      query,
    );
  }

  async detail(id: string, actor: AuthenticatedUser) {
    const role = await this.loadVisible(id, actor);
    const counts = await this.store.countAssignedUsersByRoleIds([role.id]);
    return this.toPublic(role, counts.get(role.id) ?? 0);
  }

  /** RBAC-03 — a role can only grant permissions the creator holds. */
  async create(dto: CreateRoleDto, actor: AuthenticatedUser) {
    const orgId = this.requireOrg(actor);
    const codes = await this.resolveGrantableCodes(dto.permissionCodes, actor);
    await this.assertNameAvailable(orgId, dto.name.trim());

    const saved = await this.store.createCustomRole({
      organizationId: orgId,
      name: dto.name.trim(),
      permissionCodes: codes,
    });
    this.logger.log(`event role.updated.v1 ${JSON.stringify({ roleId: saved.id, action: 'created' })}`);
    return this.toPublic(saved, 0);
  }

  /** RBAC-03 — clones a system or custom role (system roles are otherwise read-only). */
  async clone(id: string, dto: CloneRoleDto, actor: AuthenticatedUser) {
    const source = await this.loadVisible(id, actor);
    return this.create({ name: dto.name, permissionCodes: source.permissionCodes }, actor);
  }

  async update(id: string, dto: UpdateRoleDto, actor: AuthenticatedUser) {
    const role = await this.loadVisible(id, actor);
    assertRoleIsEditable(role.organizationId === null);

    const patch: { name?: string; permissionCodes?: string[] } = {};
    if (dto.name && dto.name.trim() !== role.name) {
      await this.assertNameAvailable(this.requireOrg(actor), dto.name.trim(), role.id);
      patch.name = dto.name.trim();
    }

    if (dto.permissionCodes) {
      patch.permissionCodes = await this.resolveGrantableCodes(dto.permissionCodes, actor);
    }

    const saved = await this.store.updateCustomRole(role.id, patch);
    const affected = await this.store.findUserIdsAssignedToRole(saved.id);
    for (const userId of affected) {
      await this.abilities.invalidateAndBump(userId);
    }
    this.logger.log(`event role.updated.v1 ${JSON.stringify({ roleId: saved.id, action: 'updated' })}`);
    const counts = await this.store.countAssignedUsersByRoleIds([saved.id]);
    return this.toPublic(saved, counts.get(saved.id) ?? 0);
  }

  /** RBAC-03 — blocked while assigned; UI offers reassignment first. */
  async remove(id: string, actor: AuthenticatedUser): Promise<void> {
    const role = await this.loadVisible(id, actor);
    assertRoleIsEditable(role.organizationId === null);
    const assigned = await this.store.countUsersAssignedToRole(role.id);
    assertRoleNotAssigned(assigned);
    await this.store.deleteRole(role.id);
  }

  private async resolveGrantableCodes(requested: string[], actor: AuthenticatedUser): Promise<string[]> {
    assertNoPrivilegeEscalation(actor, requested);

    const catalogue = await this.store.findPermissionsByCodes(requested);
    if (catalogue.length !== requested.length) {
      const known = new Set(catalogue.map((p) => p.code));
      throw AppError.badRequest(RbacErrorCodes.ROLE_NOT_FOUND, 'Unknown permission codes', {
        unknown: requested.filter((code) => !known.has(code)),
      });
    }

    const featureKeys = actor.organizationId ? await this.abilities.planFeatureKeys(actor.organizationId) : [];
    const allowed = new Set(filterPermissionsByPlan(catalogue, featureKeys).map((p) => p.code));
    const gated = requested.filter((code) => !allowed.has(code));
    if (gated.length) {
      throw AppError.forbidden(
        RbacErrorCodes.PERMISSION_NOT_IN_PLAN,
        'Some permissions are not included in this plan',
        { gated },
      );
    }
    return requested;
  }

  private async assertNameAvailable(organizationId: string, name: string, exceptId?: string) {
    if (SYSTEM_ROLES.some((n) => n.toLowerCase() === name.toLowerCase())) {
      throw AppError.conflict(RbacErrorCodes.ROLE_NAME_TAKEN, 'A role with this name already exists');
    }
    const existing = await this.store.findCustomRoleByName(organizationId, name);
    if (existing && existing.id !== exceptId) {
      throw AppError.conflict(RbacErrorCodes.ROLE_NAME_TAKEN, 'A role with this name already exists');
    }
  }

  private async loadVisible(id: string, actor: AuthenticatedUser) {
    const role = await this.store.findRoleById(id);
    if (!role || (role.organizationId && role.organizationId !== actor.organizationId)) {
      throw AppError.notFound(RbacErrorCodes.ROLE_NOT_FOUND, 'Role not found');
    }
    return role;
  }

  private toPublic(role: AccessRole, assignedUserCount: number) {
    return {
      id: role.id,
      name: role.name,
      isSystemRole: role.organizationId === null,
      permissionCodes: role.permissionCodes,
      assignedUserCount,
    };
  }

  private requireOrg(actor: AuthenticatedUser): string {
    if (!actor.organizationId) {
      throw AppError.forbidden(RbacErrorCodes.TENANT_ONLY, 'Tenant access only');
    }
    return actor.organizationId;
  }
}
