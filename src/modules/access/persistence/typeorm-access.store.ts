import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ILike, In, IsNull, Not, Repository } from 'typeorm';
import { CURRENT_SUBSCRIPTION_STATUSES } from '../../../common/constants/billing.constants.js';
import type { Industry, IndustryModule } from '../../../common/constants/industry.constants.js';
import type { RoleScope } from '../../../common/constants/rbac.constants.js';
import { RIDER_PERSONA_VALUES, type TenantPersona } from '../../../common/constants/user.constants.js';
import type { UserScope } from '../../../common/types/authenticated-user.js';
import { OrganizationEntity } from '../../../database/entities/organization.entity.js';
import { PermissionEntity } from '../../../database/entities/permission.entity.js';
import { RoleEntity } from '../../../database/entities/role.entity.js';
import { SchoolEntity } from '../../../database/entities/school.entity.js';
import { SubscriptionEntity } from '../../../database/entities/subscription.entity.js';
import { UserRoleSchoolEntity } from '../../../database/entities/user-role-school.entity.js';
import { UserRoleEntity } from '../../../database/entities/user-role.entity.js';
import { UserEntity } from '../../../database/entities/user.entity.js';
import type {
  AccessAbilityAssignment,
  AccessCreateDemoUserInput,
  AccessCreateSchoolInput,
  AccessInviteUserInput,
  AccessOrganization,
  AccessPermission,
  AccessRole,
  AccessRoleAssignment,
  AccessRoleAssignmentWrite,
  AccessRoleListQuery,
  AccessStore,
  AccessUser,
  AccessUserListQuery,
  AccessUserRoleLink,
} from './access.store.js';

@Injectable()
export class TypeOrmAccessStore implements AccessStore {
  constructor(
    @InjectRepository(UserEntity) private readonly users: Repository<UserEntity>,
    @InjectRepository(UserRoleEntity) private readonly userRoles: Repository<UserRoleEntity>,
    @InjectRepository(UserRoleSchoolEntity) private readonly userRoleSchools: Repository<UserRoleSchoolEntity>,
    @InjectRepository(RoleEntity) private readonly roles: Repository<RoleEntity>,
    @InjectRepository(SchoolEntity) private readonly schools: Repository<SchoolEntity>,
    @InjectRepository(SubscriptionEntity) private readonly subscriptions: Repository<SubscriptionEntity>,
    @InjectRepository(PermissionEntity) private readonly permissions: Repository<PermissionEntity>,
    @InjectRepository(OrganizationEntity) private readonly orgs: Repository<OrganizationEntity>,
  ) {}

  async listUsersInOrg(query: AccessUserListQuery): Promise<{ rows: AccessUser[]; total: number }> {
    const qb = this.users
      .createQueryBuilder('user')
      .where('user.organization_id = :orgId', { orgId: query.organizationId });

    if (query.status) qb.andWhere('user.status = :status', { status: query.status });
    if (query.q) {
      qb.andWhere('(user.name ILIKE :q OR user.email ILIKE :q OR user.phone ILIKE :q)', {
        q: `%${query.q}%`,
      });
    }
    if (query.roleId) {
      qb.andWhere(
        `EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = user.id AND ur.role_id = :roleId)`,
        { roleId: query.roleId },
      );
    }
    if (query.schoolId) {
      qb.andWhere(
        `(
          EXISTS (
            SELECT 1 FROM user_roles ur
            WHERE ur.user_id = user.id AND ur.scope = 'ORG'
          )
          OR EXISTS (
            SELECT 1 FROM user_roles ur
            JOIN user_role_sites urs ON urs.user_role_id = ur.id
            WHERE ur.user_id = user.id AND urs.site_id = :schoolId
          )
        )`,
        { schoolId: query.schoolId },
      );
    }
    if (query.actorSchoolIds) {
      const ids = query.actorSchoolIds.length ? query.actorSchoolIds : ['00000000-0000-0000-0000-000000000000'];
      qb.andWhere(
        `(
          EXISTS (
            SELECT 1 FROM user_roles ur
            WHERE ur.user_id = user.id AND ur.scope = 'ORG'
          )
          OR EXISTS (
            SELECT 1 FROM user_roles ur
            JOIN user_role_sites urs ON urs.user_role_id = ur.id
            WHERE ur.user_id = user.id AND urs.site_id IN (:...actorSchools)
          )
        )`,
        { actorSchools: ids },
      );
    }

    qb.orderBy(`user.${query.sortField}`, query.sortDirection);
    const [rows, total] = await qb.skip(query.skip).take(query.take).getManyAndCount();
    return { rows: rows.map((row) => this.toUser(row)), total };
  }

  async findUserById(id: string): Promise<AccessUser | null> {
    const row = await this.users.findOneBy({ id });
    return row ? this.toUser(row) : null;
  }

  async requireUserById(id: string): Promise<AccessUser> {
    const row = await this.users.findOneByOrFail({ id });
    return this.toUser(row);
  }

  async inviteUser(input: AccessInviteUserInput): Promise<AccessUser> {
    const user = await this.users.save(
      this.users.create({
        organizationId: input.organizationId,
        name: input.name,
        email: input.email,
        phone: input.phone,
        passwordHash: null,
        status: 'INVITED',
        persona: input.persona,
        scope: 'ORG',
        schoolIds: [],
        permissions: [],
        tokenVersion: 0,
        inviteTokenHash: input.inviteTokenHash,
        inviteExpiresAt: input.inviteExpiresAt,
      }),
    );
    return this.toUser(user);
  }

  async updateUserProfile(
    id: string,
    patch: { name?: string; email?: string | null; phone?: string | null },
  ): Promise<void> {
    const user = await this.users.findOneBy({ id });
    if (!user) return;
    if (patch.name !== undefined) user.name = patch.name;
    if (patch.email !== undefined) user.email = patch.email;
    if (patch.phone !== undefined) user.phone = patch.phone;
    await this.users.save(user);
  }

  async deactivateUser(id: string): Promise<void> {
    const user = await this.users.findOneBy({ id });
    if (!user) return;
    user.status = 'INACTIVE';
    user.tokenVersion += 1;
    await this.users.save(user);
  }

  async activateUser(id: string): Promise<void> {
    const user = await this.users.findOneBy({ id });
    if (!user) return;
    user.status = 'ACTIVE';
    await this.users.save(user);
  }

  async refreshInviteToken(id: string, tokenHash: string, expiresAt: Date): Promise<void> {
    const user = await this.users.findOneBy({ id });
    if (!user) return;
    user.inviteTokenHash = tokenHash;
    user.inviteExpiresAt = expiresAt;
    await this.users.save(user);
  }

  async updateUserPersona(id: string, persona: TenantPersona): Promise<void> {
    await this.users.update({ id }, { persona });
  }

  async findUserByOrgEmail(organizationId: string, email: string): Promise<AccessUser | null> {
    const row = await this.users.findOne({ where: { organizationId, email } });
    return row ? this.toUser(row) : null;
  }

  async findUserByOrgPhone(organizationId: string, phone: string): Promise<AccessUser | null> {
    const row = await this.users.findOne({ where: { organizationId, phone } });
    return row ? this.toUser(row) : null;
  }

  countBillableUsers(organizationId: string): Promise<number> {
    return this.users.count({
      where: { organizationId, status: In(['ACTIVE', 'INVITED']), persona: Not(In([...RIDER_PERSONA_VALUES])) },
    });
  }

  async findPlanUserLimit(organizationId: string): Promise<number> {
    const sub = await this.findCurrentSubscription(organizationId);
    return sub?.plan?.limits?.users ?? Number.MAX_SAFE_INTEGER;
  }

  async findUserIdsByPersona(persona: TenantPersona): Promise<string[]> {
    const rows = await this.users.find({ where: { persona }, select: ['id'] });
    return rows.map((row) => row.id);
  }

  async createDemoUser(input: AccessCreateDemoUserInput): Promise<AccessUser> {
    const user = await this.users.save(
      this.users.create({
        organizationId: input.organizationId,
        name: input.name,
        email: input.email,
        phone: null,
        passwordHash: input.passwordHash,
        status: 'ACTIVE',
        persona: input.persona,
        scope: 'SCHOOL',
        schoolIds: [],
        permissions: [],
        tokenVersion: 0,
      }),
    );
    return this.toUser(user);
  }

  async findRoleAssignmentsForUsers(userIds: string[]): Promise<Map<string, AccessRoleAssignment[]>> {
    const map = new Map<string, AccessRoleAssignment[]>();
    if (!userIds.length) return map;
    const rows = await this.userRoles.find({
      where: { userId: In(userIds) },
      relations: ['role', 'schools'],
    });
    for (const row of rows) {
      const list = map.get(row.userId) ?? [];
      list.push({
        roleId: row.roleId,
        roleName: row.role?.name ?? '',
        scope: row.scope,
        schoolIds: (row.schools ?? []).map((s) => s.schoolId),
      });
      map.set(row.userId, list);
    }
    return map;
  }

  async findUserRoleScopes(userId: string): Promise<{ scope: string; schoolIds: string[] }[]> {
    const rows = await this.userRoles.find({
      where: { userId },
      relations: ['schools'],
    });
    return rows.map((row) => ({
      scope: row.scope,
      schoolIds: (row.schools ?? []).map((s) => s.schoolId),
    }));
  }

  async writeUserRoleAssignments(userId: string, assignments: AccessRoleAssignmentWrite[]): Promise<void> {
    for (const assignment of assignments) {
      const row = await this.userRoles.save(
        this.userRoles.create({
          userId,
          roleId: assignment.roleId,
          scope: assignment.scope,
          validFrom: assignment.validFrom ?? null,
          validUntil: assignment.validUntil ?? null,
          schools: [],
        }),
      );
      if (assignment.scope === 'SCHOOL' && assignment.schoolIds?.length) {
        await this.userRoleSchools.save(
          assignment.schoolIds.map((schoolId) =>
            this.userRoleSchools.create({ userRoleId: row.id, schoolId }),
          ),
        );
      }
    }
  }

  async deleteUserRoleAssignments(userId: string): Promise<void> {
    await this.userRoles.delete({ userId });
  }

  async userHoldsRole(userId: string, roleId: string): Promise<boolean> {
    return (await this.userRoles.count({ where: { userId, roleId } })) > 0;
  }

  async findActiveOrgAdminUserIds(organizationId: string, roleId: string): Promise<string[]> {
    const rows = await this.userRoles
      .createQueryBuilder('ur')
      .innerJoin(UserEntity, 'u', 'u.id = ur.user_id')
      .where('ur.role_id = :roleId', { roleId })
      .andWhere('u.organization_id = :organizationId', { organizationId })
      .andWhere('u.status = :status', { status: 'ACTIVE' })
      .select('u.id', 'id')
      .getRawMany<{ id: string }>();
    return rows.map((row) => row.id);
  }

  async findUserRoleLink(userId: string, roleId: string): Promise<AccessUserRoleLink | null> {
    const existing = await this.userRoles.findOne({ where: { userId, roleId } });
    if (!existing) return null;
    return {
      id: existing.id,
      schoolIds: (existing.schools ?? []).map((s) => s.schoolId),
    };
  }

  async addRoleSchools(userRoleId: string, schoolIds: string[]): Promise<void> {
    if (!schoolIds.length) return;
    await this.userRoleSchools.save(
      schoolIds.map((schoolId) => this.userRoleSchools.create({ userRoleId, schoolId })),
    );
  }

  async createUserRoleLink(input: {
    userId: string;
    roleId: string;
    scope: RoleScope;
    schoolIds: string[];
  }): Promise<void> {
    const row = await this.userRoles.save(
      this.userRoles.create({
        userId: input.userId,
        roleId: input.roleId,
        scope: input.scope,
        validFrom: null,
        validUntil: null,
        schools: [],
      }),
    );
    if (input.scope === 'SCHOOL' && input.schoolIds.length) {
      await this.addRoleSchools(row.id, input.schoolIds);
    }
  }

  async countSchoolsInOrg(organizationId: string, schoolIds: string[]): Promise<number> {
    if (!schoolIds.length) return 0;
    const schools = await this.schools.find({
      where: { id: In(schoolIds), organizationId },
    });
    return schools.length;
  }

  async findSchoolByIdOrOrgCode(
    id: string,
    organizationId: string,
    code: string,
  ): Promise<{ id: string } | null> {
    const existing = await this.schools.findOne({
      where: [{ id }, { organizationId, code }],
    });
    return existing ? { id: existing.id } : null;
  }

  async createSchool(input: AccessCreateSchoolInput): Promise<{ id: string }> {
    const school = await this.schools.save(
      this.schools.create({
        id: input.id,
        organizationId: input.organizationId,
        name: input.name,
        code: input.code,
        status: 'ACTIVE',
        board: 'CBSE',
        address: input.address,
        latitude: 28.6139,
        longitude: 77.209,
        timezone: 'Asia/Kolkata',
      }),
    );
    return { id: school.id };
  }

  async findRoleById(id: string): Promise<AccessRole | null> {
    const role = await this.roles.findOne({ where: { id } });
    return role ? this.toRole(role) : null;
  }

  async findRolesByIds(ids: string[]): Promise<AccessRole[]> {
    if (!ids.length) return [];
    const rows = await this.roles.find({ where: { id: In(ids) } });
    return rows.map((row) => this.toRole(row));
  }

  async findSystemRoleByName(name: string): Promise<AccessRole | null> {
    const role = await this.roles.findOne({ where: { name, organizationId: IsNull() } });
    return role ? this.toRole(role) : null;
  }

  async listRolesForOrg(query: AccessRoleListQuery): Promise<{ rows: AccessRole[]; total: number }> {
    const qb = this.roles
      .createQueryBuilder('role')
      .leftJoinAndSelect('role.permissions', 'permission')
      .where('(role.organization_id IS NULL OR role.organization_id = :orgId)', { orgId: query.organizationId });

    if (query.q) qb.andWhere('role.name ILIKE :q', { q: `%${query.q}%` });
    qb.orderBy(`role.${query.sortField}`, query.sortDirection);

    const [rows, total] = await qb.skip(query.skip).take(query.take).getManyAndCount();
    return { rows: rows.map((row) => this.toRole(row)), total };
  }

  async createCustomRole(input: {
    organizationId: string;
    name: string;
    permissionCodes: string[];
  }): Promise<AccessRole> {
    const role = this.roles.create({
      organizationId: input.organizationId,
      name: input.name,
      permissions: await this.loadPermissions(input.permissionCodes),
    });
    const saved = await this.roles.save(role);
    return this.toRole(saved);
  }

  async updateCustomRole(
    id: string,
    patch: { name?: string; permissionCodes?: string[] },
  ): Promise<AccessRole> {
    const role = await this.roles.findOneByOrFail({ id });
    if (patch.name !== undefined) role.name = patch.name;
    if (patch.permissionCodes) {
      role.permissions = await this.loadPermissions(patch.permissionCodes);
    }
    const saved = await this.roles.save(role);
    return this.toRole(saved);
  }

  async deleteRole(id: string): Promise<void> {
    const role = await this.roles.findOneByOrFail({ id });
    await this.roles.remove(role);
  }

  async findCustomRoleByName(organizationId: string, name: string): Promise<{ id: string } | null> {
    const existing = await this.roles.findOne({
      where: { organizationId, name: ILike(name) },
    });
    return existing ? { id: existing.id } : null;
  }

  countUsersAssignedToRole(roleId: string): Promise<number> {
    return this.userRoles.count({ where: { roleId } });
  }

  async findUserIdsAssignedToRole(roleId: string): Promise<string[]> {
    const rows = await this.userRoles.find({ where: { roleId } });
    return rows.map((row) => row.userId);
  }

  async countAssignedUsersByRoleIds(roleIds: string[]): Promise<Map<string, number>> {
    const counts = new Map<string, number>();
    if (!roleIds.length) return counts;
    const rows = await this.userRoles
      .createQueryBuilder('ur')
      .select('ur.role_id', 'roleId')
      .addSelect('COUNT(DISTINCT ur.user_id)', 'count')
      .where('ur.role_id IN (:...roleIds)', { roleIds })
      .groupBy('ur.role_id')
      .getRawMany<{ roleId: string; count: string }>();
    for (const row of rows) counts.set(row.roleId, Number(row.count));
    return counts;
  }

  async createSystemRole(name: string): Promise<AccessRole> {
    const role = await this.roles.save(this.roles.create({ organizationId: null, name, permissions: [] }));
    return this.toRole(role);
  }

  async setRolePermissionCodes(roleId: string, codes: string[]): Promise<void> {
    const role = await this.roles.findOneByOrFail({ id: roleId });
    role.permissions = await this.loadPermissions(codes);
    await this.roles.save(role);
  }

  async listPermissionCatalogue(filter: { module?: string; q?: string }): Promise<AccessPermission[]> {
    const where: Record<string, unknown> = {};
    if (filter.module) where.module = filter.module;
    if (filter.q) where.label = ILike(`%${filter.q}%`);
    const rows = await this.permissions.find({ where, order: { module: 'ASC', code: 'ASC' } });
    return rows.map((row) => this.toPermission(row));
  }

  async findPermissionsByCodes(codes: string[]): Promise<AccessPermission[]> {
    if (!codes.length) return [];
    const rows = await this.permissions.find({ where: { code: In(codes) } });
    return rows.map((row) => this.toPermission(row));
  }

  async upsertPermission(row: {
    code: string;
    module: string;
    label: string;
    featureKey: string | null;
  }): Promise<void> {
    await this.permissions.upsert(row, ['code']);
  }

  async findAbilityAssignments(userId: string): Promise<AccessAbilityAssignment[]> {
    const assignments = await this.userRoles.find({
      where: { userId },
      relations: ['role', 'role.permissions', 'schools'],
    });
    return assignments.map((row) => ({
      scope: row.scope,
      validFrom: row.validFrom,
      validUntil: row.validUntil,
      permissionCodes: (row.role?.permissions ?? []).map((permission) => permission.code),
      schoolIds: (row.schools ?? []).map((s) => s.schoolId),
    }));
  }

  async findOrganizationById(id: string): Promise<AccessOrganization | null> {
    const org = await this.orgs.findOneBy({ id });
    return org ? this.toOrganization(org) : null;
  }

  async findOrganizationBySlug(slug: string): Promise<AccessOrganization | null> {
    const org = await this.orgs.findOneBy({ slug });
    return org ? this.toOrganization(org) : null;
  }

  async updateOrganizationIndustry(
    id: string,
    industry: Industry,
    enabledModules: IndustryModule[],
  ): Promise<void> {
    const org = await this.orgs.findOneBy({ id });
    if (!org) return;
    org.industry = industry;
    org.enabledModules = enabledModules;
    await this.orgs.save(org);
  }

  async findPlanFeatureKeys(organizationId: string): Promise<string[]> {
    const sub = await this.findCurrentSubscription(organizationId);
    return sub?.plan?.featureKeys ?? [];
  }

  async persistDenormalizedAbility(
    userId: string,
    ability: { permissions: string[]; scope: UserScope; schoolIds: string[] },
  ): Promise<void> {
    await this.users.update(
      { id: userId },
      { permissions: ability.permissions, scope: ability.scope, schoolIds: ability.schoolIds },
    );
  }

  async bumpUserTokenVersion(userId: string): Promise<void> {
    await this.users.increment({ id: userId }, 'tokenVersion', 1);
  }

  async bumpOrganizationTokenVersions(organizationId: string): Promise<string[]> {
    const rows = await this.users.find({ where: { organizationId }, select: ['id'] });
    await this.users.increment({ organizationId }, 'tokenVersion', 1);
    return rows.map((row) => row.id);
  }

  private findCurrentSubscription(organizationId: string) {
    return this.subscriptions.findOne({
      where: { organizationId, status: In([...CURRENT_SUBSCRIPTION_STATUSES]) },
      relations: ['plan'],
      order: { createdAt: 'DESC' },
    });
  }

  private async loadPermissions(codes: string[]): Promise<PermissionEntity[]> {
    if (!codes.length) return [];
    return this.permissions.findBy({ code: In(codes) });
  }

  private toUser(row: UserEntity): AccessUser {
    return {
      id: row.id,
      organizationId: row.organizationId,
      name: row.name,
      email: row.email,
      phone: row.phone,
      status: row.status,
      persona: row.persona,
      scope: row.scope,
      schoolIds: row.schoolIds ?? [],
      permissions: row.permissions ?? [],
      createdAt: row.createdAt,
    };
  }

  private toRole(row: RoleEntity): AccessRole {
    return {
      id: row.id,
      organizationId: row.organizationId,
      name: row.name,
      permissionCodes: (row.permissions ?? []).map((permission) => permission.code),
    };
  }

  private toPermission(row: PermissionEntity): AccessPermission {
    return {
      code: row.code,
      module: row.module,
      label: row.label,
      featureKey: row.featureKey,
    };
  }

  private toOrganization(row: OrganizationEntity): AccessOrganization {
    return {
      id: row.id,
      slug: row.slug,
      industry: row.industry ?? 'SCHOOL',
      enabledModules: row.enabledModules ?? [],
    };
  }
}
