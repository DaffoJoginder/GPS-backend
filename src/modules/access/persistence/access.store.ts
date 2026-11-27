import type { Industry, IndustryModule } from '../../../common/constants/industry.constants.js';
import type { RoleScope } from '../../../common/constants/rbac.constants.js';
import type { TenantPersona, UserStatus } from '../../../common/constants/user.constants.js';
import type { UserScope } from '../../../common/types/authenticated-user.js';

export const ACCESS_STORE = Symbol('ACCESS_STORE');

export type AccessUser = {
  id: string;
  organizationId: string;
  name: string;
  email: string | null;
  phone: string | null;
  status: UserStatus;
  persona: TenantPersona;
  scope: UserScope;
  schoolIds: string[];
  permissions: string[];
  createdAt: Date;
};

export type AccessRoleAssignment = {
  roleId: string;
  roleName: string;
  scope: string;
  schoolIds: string[];
};

export type AccessRoleAssignmentWrite = {
  roleId: string;
  scope: RoleScope;
  schoolIds?: string[];
  validFrom?: Date | null;
  validUntil?: Date | null;
};

export type AccessRole = {
  id: string;
  organizationId: string | null;
  name: string;
  permissionCodes: string[];
};

export type AccessPermission = {
  code: string;
  module: string;
  label: string;
  featureKey: string | null;
};

export type AccessUserListQuery = {
  organizationId: string;
  status?: 'ACTIVE' | 'INACTIVE' | 'INVITED';
  q?: string;
  roleId?: string;
  schoolId?: string;
  actorSchoolIds?: string[];
  sortField: string;
  sortDirection: 'ASC' | 'DESC';
  skip: number;
  take: number;
};

export type AccessRoleListQuery = {
  organizationId: string;
  q?: string;
  sortField: string;
  sortDirection: 'ASC' | 'DESC';
  skip: number;
  take: number;
};

export type AccessAbilityAssignment = {
  scope: RoleScope;
  validFrom: Date | null;
  validUntil: Date | null;
  permissionCodes: string[];
  schoolIds: string[];
};

export type AccessOrganization = {
  id: string;
  slug: string;
  industry: Industry;
  enabledModules: IndustryModule[];
};

export type AccessInviteUserInput = {
  organizationId: string;
  name: string;
  email: string | null;
  phone: string | null;
  persona: TenantPersona;
  inviteTokenHash: string;
  inviteExpiresAt: Date;
};

export type AccessCreateDemoUserInput = {
  organizationId: string;
  name: string;
  email: string;
  persona: TenantPersona;
  passwordHash: string;
};

export type AccessCreateSchoolInput = {
  id: string;
  organizationId: string;
  name: string;
  code: string;
  address: string;
};

export type AccessUserRoleLink = {
  id: string;
  schoolIds: string[];
};

/** Persistence port — TypeORM today, any store later. No query-engine types here. */
export interface AccessStore {
  listUsersInOrg(query: AccessUserListQuery): Promise<{ rows: AccessUser[]; total: number }>;
  findUserById(id: string): Promise<AccessUser | null>;
  requireUserById(id: string): Promise<AccessUser>;
  inviteUser(input: AccessInviteUserInput): Promise<AccessUser>;
  updateUserProfile(id: string, patch: { name?: string; email?: string | null; phone?: string | null }): Promise<void>;
  deactivateUser(id: string): Promise<void>;
  activateUser(id: string): Promise<void>;
  refreshInviteToken(id: string, tokenHash: string, expiresAt: Date): Promise<void>;
  updateUserPersona(id: string, persona: TenantPersona): Promise<void>;
  findUserByOrgEmail(organizationId: string, email: string): Promise<AccessUser | null>;
  findUserByOrgPhone(organizationId: string, phone: string): Promise<AccessUser | null>;
  countBillableUsers(organizationId: string): Promise<number>;
  findPlanUserLimit(organizationId: string): Promise<number>;
  findUserIdsByPersona(persona: TenantPersona): Promise<string[]>;
  createDemoUser(input: AccessCreateDemoUserInput): Promise<AccessUser>;

  findRoleAssignmentsForUsers(userIds: string[]): Promise<Map<string, AccessRoleAssignment[]>>;
  findUserRoleScopes(userId: string): Promise<{ scope: string; schoolIds: string[] }[]>;
  writeUserRoleAssignments(userId: string, assignments: AccessRoleAssignmentWrite[]): Promise<void>;
  deleteUserRoleAssignments(userId: string): Promise<void>;
  userHoldsRole(userId: string, roleId: string): Promise<boolean>;
  findActiveOrgAdminUserIds(organizationId: string, roleId: string): Promise<string[]>;
  findUserRoleLink(userId: string, roleId: string): Promise<AccessUserRoleLink | null>;
  addRoleSchools(userRoleId: string, schoolIds: string[]): Promise<void>;
  createUserRoleLink(input: {
    userId: string;
    roleId: string;
    scope: RoleScope;
    schoolIds: string[];
  }): Promise<void>;

  countSchoolsInOrg(organizationId: string, schoolIds: string[]): Promise<number>;
  findSchoolByIdOrOrgCode(id: string, organizationId: string, code: string): Promise<{ id: string } | null>;
  createSchool(input: AccessCreateSchoolInput): Promise<{ id: string }>;

  findRoleById(id: string): Promise<AccessRole | null>;
  findRolesByIds(ids: string[]): Promise<AccessRole[]>;
  findSystemRoleByName(name: string): Promise<AccessRole | null>;
  listRolesForOrg(query: AccessRoleListQuery): Promise<{ rows: AccessRole[]; total: number }>;
  createCustomRole(input: { organizationId: string; name: string; permissionCodes: string[] }): Promise<AccessRole>;
  updateCustomRole(id: string, patch: { name?: string; permissionCodes?: string[] }): Promise<AccessRole>;
  deleteRole(id: string): Promise<void>;
  findCustomRoleByName(organizationId: string, name: string): Promise<{ id: string } | null>;
  countUsersAssignedToRole(roleId: string): Promise<number>;
  findUserIdsAssignedToRole(roleId: string): Promise<string[]>;
  countAssignedUsersByRoleIds(roleIds: string[]): Promise<Map<string, number>>;
  createSystemRole(name: string): Promise<AccessRole>;
  setRolePermissionCodes(roleId: string, codes: string[]): Promise<void>;

  listPermissionCatalogue(filter: { module?: string; q?: string }): Promise<AccessPermission[]>;
  findPermissionsByCodes(codes: string[]): Promise<AccessPermission[]>;
  upsertPermission(row: { code: string; module: string; label: string; featureKey: string | null }): Promise<void>;

  findAbilityAssignments(userId: string): Promise<AccessAbilityAssignment[]>;
  findOrganizationById(id: string): Promise<AccessOrganization | null>;
  findOrganizationBySlug(slug: string): Promise<AccessOrganization | null>;
  updateOrganizationIndustry(id: string, industry: Industry, enabledModules: IndustryModule[]): Promise<void>;
  findPlanFeatureKeys(organizationId: string): Promise<string[]>;
  persistDenormalizedAbility(
    userId: string,
    ability: { permissions: string[]; scope: UserScope; schoolIds: string[] },
  ): Promise<void>;
  bumpUserTokenVersion(userId: string): Promise<void>;
  bumpOrganizationTokenVersions(organizationId: string): Promise<string[]>;
}
