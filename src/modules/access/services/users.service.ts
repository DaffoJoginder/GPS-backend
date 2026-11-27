import { Inject, Injectable, Logger } from '@nestjs/common';
import { CommonErrorCodes, RbacErrorCodes, SchoolErrorCodes } from '../../../common/constants/error-codes.js';
import {
  PERSONA_FOR_SYSTEM_ROLE,
} from '../../../common/constants/system-role-permissions.js';
import {
  INVITE_TOKEN_TTL_DAYS,
  type TenantPersona,
} from '../../../common/constants/user.constants.js';
import { paginate, parseSort } from '../../../common/dto/pagination.dto.js';
import { AppError } from '../../../common/errors/app.error.js';
import type { AuthenticatedUser } from '../../../common/types/authenticated-user.js';
import { normalizeEmail, randomToken, sha256 } from '../../../common/utils/crypto.util.js';
import { RedisService } from '../../../common/redis/redis.service.js';
import { MessagingService } from '../../auth/services/messaging.service.js';
import type { InviteUserDto } from '../dto/invite-user.dto.js';
import type { ListUsersDto } from '../dto/list-users.dto.js';
import type { ReplaceUserRolesDto } from '../dto/replace-user-roles.dto.js';
import type { RoleAssignmentDto } from '../dto/role-assignment.dto.js';
import type { UpdateUserDto } from '../dto/update-user.dto.js';
import type { UserStatusDto } from '../dto/user-status.dto.js';
import {
  ACCESS_STORE,
  type AccessRoleAssignment,
  type AccessStore,
  type AccessUser,
} from '../persistence/access.store.js';
import { assertNotLastOrgAdmin } from '../utils/last-org-admin.util.js';
import {
  assertNoPrivilegeEscalation,
  assertSchoolsInActorScope,
  assertScopeAssignable,
  assertValidScopeShape,
} from '../utils/scope.util.js';
import { AbilityService } from './ability.service.js';

/** RBAC-05/06/07 — user invite, activation and role assignment. */
@Injectable()
export class UsersService {
  private readonly logger = new Logger(UsersService.name);

  constructor(
    @Inject(ACCESS_STORE) private readonly store: AccessStore,
    private readonly abilities: AbilityService,
    private readonly messaging: MessagingService,
    private readonly redis: RedisService,
  ) {}

  async list(query: ListUsersDto, actor: AuthenticatedUser) {
    const orgId = this.requireOrg(actor);
    const { field, direction } = parseSort(query.sort, ['name', 'createdAt', 'status'], 'name');

    if (query.schoolId) this.assertSchoolVisible(actor, query.schoolId);

    const { rows, total } = await this.store.listUsersInOrg({
      organizationId: orgId,
      status: query.status,
      q: query.q,
      roleId: query.roleId,
      schoolId: query.schoolId,
      actorSchoolIds: actor.scope === 'SCHOOL' ? actor.schoolIds : undefined,
      sortField: field,
      sortDirection: direction,
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    });

    const assignments = await this.store.findRoleAssignmentsForUsers(rows.map((u) => u.id));
    return paginate(
      rows.map((user) => this.toPublic(user, assignments.get(user.id) ?? [])),
      total,
      query,
    );
  }

  async detail(id: string, actor: AuthenticatedUser) {
    const user = await this.loadInOrg(id, actor);
    await this.assertUserVisible(user, actor);
    const assignments = await this.store.findRoleAssignmentsForUsers([user.id]);
    return this.toPublic(user, assignments.get(user.id) ?? []);
  }

  async create(dto: InviteUserDto, actor: AuthenticatedUser) {
    const orgId = this.requireOrg(actor);
    if (!dto.email && !dto.phone) {
      throw AppError.badRequest(CommonErrorCodes.BAD_REQUEST, 'Email or phone is required');
    }

    await this.assertAssignments(dto.roleAssignments, actor, orgId);
    await this.assertUniqueIdentity(orgId, dto.email, dto.phone);
    await this.assertWithinPlan(orgId);

    const inviteToken = randomToken();
    const persona = await this.personaFromAssignments(dto.roleAssignments);
    const user = await this.store.inviteUser({
      organizationId: orgId,
      name: dto.name.trim(),
      email: dto.email ? normalizeEmail(dto.email) : null,
      phone: dto.phone ?? null,
      persona,
      inviteTokenHash: sha256(inviteToken),
      inviteExpiresAt: new Date(Date.now() + INVITE_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000),
    });

    await this.store.writeUserRoleAssignments(
      user.id,
      dto.roleAssignments.map((assignment) => ({
        roleId: assignment.roleId,
        scope: assignment.scope,
        schoolIds: assignment.schoolIds,
        validFrom: assignment.validFrom ? new Date(assignment.validFrom) : null,
        validUntil: assignment.validUntil ? new Date(assignment.validUntil) : null,
      })),
    );
    await this.abilities.invalidateAndBump(user.id);
    this.messaging.sendInvite(dto.email ?? dto.phone!, inviteToken);

    const assignments = await this.store.findRoleAssignmentsForUsers([user.id]);
    return this.toPublic(await this.store.requireUserById(user.id), assignments.get(user.id) ?? []);
  }

  async update(id: string, dto: UpdateUserDto, actor: AuthenticatedUser) {
    const user = await this.loadInOrg(id, actor);
    await this.assertUserVisible(user, actor);
    const patch: { name?: string; email?: string | null; phone?: string | null } = {};
    if (dto.name) {
      user.name = dto.name.trim();
      patch.name = user.name;
    }
    if (dto.email !== undefined) {
      const email = dto.email ? normalizeEmail(dto.email) : null;
      if (email !== user.email) await this.assertUniqueIdentity(user.organizationId, email ?? undefined, undefined, user.id);
      user.email = email;
      patch.email = email;
    }
    if (dto.phone !== undefined) {
      if (dto.phone !== user.phone) {
        await this.assertUniqueIdentity(user.organizationId, undefined, dto.phone ?? undefined, user.id);
      }
      user.phone = dto.phone || null;
      patch.phone = user.phone;
    }
    await this.store.updateUserProfile(user.id, patch);
    const assignments = await this.store.findRoleAssignmentsForUsers([user.id]);
    return this.toPublic(user, assignments.get(user.id) ?? []);
  }

  /** Deactivating the org's last active Org Admin is refused. */
  async changeStatus(id: string, dto: UserStatusDto, actor: AuthenticatedUser) {
    const user = await this.loadInOrg(id, actor);
    await this.assertUserVisible(user, actor);

    if (dto.action === 'DEACTIVATE') {
      if (user.status === 'INACTIVE') {
        throw AppError.conflict(RbacErrorCodes.USER_ALREADY_INACTIVE, 'User is already inactive');
      }
      if (user.status === 'ACTIVE') {
        await this.guardLastOrgAdmin(user.organizationId, user.id);
      }
      await this.store.deactivateUser(user.id);
      user.status = 'INACTIVE';
      await this.abilities.invalidate(user.id);
      this.logger.log(`event user.deactivated.v1 ${JSON.stringify({ userId: user.id })}`);
      try {
        await this.redis.client.publish(
          'rbac.events',
          JSON.stringify({ type: 'user.deactivated.v1', userId: user.id }),
        );
      } catch (error) {
        this.logger.warn(`deactivate event publish failed: ${(error as Error).message}`);
      }
    } else {
      if (user.status === 'ACTIVE') {
        throw AppError.conflict(RbacErrorCodes.USER_ALREADY_ACTIVE, 'User is already active');
      }
      if (user.status === 'INVITED') {
        throw AppError.badRequest(RbacErrorCodes.USER_ALREADY_ACTIVE, 'Invited users must accept their invite');
      }
      await this.store.activateUser(user.id);
      user.status = 'ACTIVE';
    }

    const assignments = await this.store.findRoleAssignmentsForUsers([user.id]);
    return this.toPublic(user, assignments.get(user.id) ?? []);
  }

  async resendInvite(id: string, actor: AuthenticatedUser): Promise<void> {
    const user = await this.loadInOrg(id, actor);
    await this.assertUserVisible(user, actor);
    if (user.status !== 'INVITED') {
      throw AppError.conflict(RbacErrorCodes.USER_ALREADY_ACTIVE, 'User is not awaiting an invite');
    }
    const inviteToken = randomToken();
    await this.store.refreshInviteToken(
      user.id,
      sha256(inviteToken),
      new Date(Date.now() + INVITE_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000),
    );
    this.messaging.sendInvite(user.email ?? user.phone ?? user.id, inviteToken);
  }

  /** PUT /users/:id/roles — replaces the full assignment set. */
  async replaceRoles(id: string, dto: ReplaceUserRolesDto, actor: AuthenticatedUser) {
    const user = await this.loadInOrg(id, actor);
    await this.assertUserVisible(user, actor);
    const orgId = this.requireOrg(actor);
    await this.assertAssignments(dto.roleAssignments, actor, orgId);

    const removingOrgAdmin =
      user.status === 'ACTIVE' &&
      (await this.userHoldsOrgAdmin(user.id)) &&
      !(await this.assignmentsIncludeOrgAdmin(dto.roleAssignments));
    if (removingOrgAdmin) {
      await this.guardLastOrgAdmin(orgId, user.id);
    }

    await this.store.deleteUserRoleAssignments(user.id);
    await this.store.writeUserRoleAssignments(
      user.id,
      dto.roleAssignments.map((assignment) => ({
        roleId: assignment.roleId,
        scope: assignment.scope,
        schoolIds: assignment.schoolIds,
        validFrom: assignment.validFrom ? new Date(assignment.validFrom) : null,
        validUntil: assignment.validUntil ? new Date(assignment.validUntil) : null,
      })),
    );
    await this.abilities.invalidateAndBump(user.id);
    user.persona = await this.personaFromAssignments(dto.roleAssignments);
    await this.store.updateUserPersona(user.id, user.persona);
    this.logger.log(`event user.roles_changed.v1 ${JSON.stringify({ userId: user.id })}`);

    const assignments = await this.store.findRoleAssignmentsForUsers([user.id]);
    return {
      roleAssignments: assignments.get(user.id) ?? [],
    };
  }

  private async assertAssignments(assignments: RoleAssignmentDto[], actor: AuthenticatedUser, orgId: string) {
    for (const assignment of assignments) {
      assertValidScopeShape(assignment.scope, assignment.schoolIds);
      assertScopeAssignable(actor, assignment.scope);
      if (assignment.schoolIds?.length) {
        assertSchoolsInActorScope(actor, assignment.schoolIds);
        const schoolCount = await this.store.countSchoolsInOrg(orgId, assignment.schoolIds);
        if (schoolCount !== assignment.schoolIds.length) {
          throw AppError.notFound(SchoolErrorCodes.SCHOOL_NOT_FOUND, 'One or more schools were not found');
        }
      }
      const role = await this.loadAssignableRole(assignment.roleId, orgId);
      assertNoPrivilegeEscalation(actor, role.permissionCodes);
    }
  }

  private async loadAssignableRole(roleId: string, orgId: string) {
    const role = await this.store.findRoleById(roleId);
    if (!role || (role.organizationId && role.organizationId !== orgId)) {
      throw AppError.notFound(RbacErrorCodes.ROLE_NOT_FOUND, 'Role not found');
    }
    return role;
  }

  private toPublic(user: AccessUser, roleAssignments: AccessRoleAssignment[]) {
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      status: user.status,
      persona: user.persona,
      scope: user.scope,
      schoolIds: user.schoolIds ?? [],
      roleAssignments,
      createdAt: user.createdAt,
    };
  }

  private async loadInOrg(id: string, actor: AuthenticatedUser) {
    const user = await this.store.findUserById(id);
    if (!user || user.organizationId !== actor.organizationId) {
      throw AppError.notFound(RbacErrorCodes.USER_NOT_FOUND, 'User not found');
    }
    return user;
  }

  private async assertUserVisible(user: AccessUser, actor: AuthenticatedUser) {
    if (actor.scope === 'ORG') return;
    const assignments = await this.store.findUserRoleScopes(user.id);
    const visible = assignments.some(
      (row) =>
        row.scope === 'ORG' ||
        row.schoolIds.some((schoolId) => actor.schoolIds.includes(schoolId)),
    );
    if (!visible) {
      throw AppError.forbidden(RbacErrorCodes.SCOPE_OUT_OF_BOUNDS, 'You cannot access this user');
    }
  }

  private assertSchoolVisible(actor: AuthenticatedUser, schoolId: string) {
    if (actor.scope === 'ORG') return;
    if (!actor.schoolIds.includes(schoolId)) {
      throw AppError.forbidden(
        RbacErrorCodes.SCOPE_OUT_OF_BOUNDS,
        'You cannot assign schools outside your own scope',
      );
    }
  }

  private async personaFromAssignments(assignments: RoleAssignmentDto[]): Promise<TenantPersona> {
    const roles = await this.store.findRolesByIds(assignments.map((a) => a.roleId));
    const names = new Set(roles.map((r) => r.name));
    const order: Array<keyof typeof PERSONA_FOR_SYSTEM_ROLE> = [
      'Org Admin',
      'School Admin',
      'Transport Manager',
      'Driver',
      'Attendant',
      'Parent',
    ];
    for (const name of order) {
      if (names.has(name)) return PERSONA_FOR_SYSTEM_ROLE[name];
    }
    return 'TM';
  }

  private async userHoldsOrgAdmin(userId: string): Promise<boolean> {
    const oa = await this.store.findSystemRoleByName('Org Admin');
    if (!oa) return false;
    return this.store.userHoldsRole(userId, oa.id);
  }

  private async assignmentsIncludeOrgAdmin(assignments: RoleAssignmentDto[]): Promise<boolean> {
    const oa = await this.store.findSystemRoleByName('Org Admin');
    return Boolean(oa && assignments.some((a) => a.roleId === oa.id));
  }

  private async guardLastOrgAdmin(organizationId: string, userId: string) {
    const oa = await this.store.findSystemRoleByName('Org Admin');
    if (!oa) return;
    const rows = await this.store.findActiveOrgAdminUserIds(organizationId, oa.id);
    const remaining = rows.filter((id) => id !== userId).length;
    if (rows.some((id) => id === userId)) {
      assertNotLastOrgAdmin(remaining);
    }
  }

  private async assertUniqueIdentity(
    organizationId: string,
    email?: string,
    phone?: string,
    exceptId?: string,
  ) {
    if (email) {
      const existing = await this.store.findUserByOrgEmail(organizationId, normalizeEmail(email));
      if (existing && existing.id !== exceptId) {
        throw AppError.conflict(CommonErrorCodes.CONFLICT, 'A user with this email already exists');
      }
    }
    if (phone) {
      const existing = await this.store.findUserByOrgPhone(organizationId, phone);
      if (existing && existing.id !== exceptId) {
      throw AppError.conflict(CommonErrorCodes.CONFLICT, 'A user with this phone already exists');
      }
    }
  }

  private async assertWithinPlan(organizationId: string) {
    const current = await this.store.countBillableUsers(organizationId);
    const limit = await this.store.findPlanUserLimit(organizationId);
    if (current >= limit) {
      throw AppError.forbidden(
        RbacErrorCodes.USER_LIMIT_REACHED,
        `This organization's plan allows up to ${limit} users. Upgrade your plan to add more.`,
        { limit, current },
      );
    }
  }

  private requireOrg(actor: AuthenticatedUser): string {
    if (!actor.organizationId) {
      throw AppError.forbidden(RbacErrorCodes.TENANT_ONLY, 'Tenant access only');
    }
    return actor.organizationId;
  }
}
