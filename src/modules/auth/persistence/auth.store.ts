import type { TokenAudience } from '../../../common/constants/auth.constants.js';
import type { Industry, IndustryModule } from '../../../common/constants/industry.constants.js';
import type { OrgStatus, PlatformUserRole } from '../../../common/constants/platform.constants.js';
import type { TenantPersona, UserStatus } from '../../../common/constants/user.constants.js';
import type { UserScope } from '../../../common/types/authenticated-user.js';

export const AUTH_STORE = Symbol('AUTH_STORE');

export type AuthOrganization = {
  id: string;
  slug: string;
  industry: Industry;
  enabledModules: IndustryModule[];
  status: OrgStatus;
};

export type AuthTenantUser = {
  id: string;
  organizationId: string;
  name: string;
  email: string | null;
  phone: string | null;
  passwordHash: string | null;
  status: UserStatus;
  persona: TenantPersona;
  scope: UserScope;
  schoolIds: string[];
  permissions: string[];
  tokenVersion: number;
  preferredLanguage: string;
  inviteTokenHash: string | null;
  inviteExpiresAt: Date | null;
  organization: AuthOrganization | null;
};

export type AuthPlatformUser = {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  status: UserStatus;
  permissions: string[];
  tokenVersion: number;
};

export type AuthPasswordReset = {
  id: string;
  userId: string;
  audience: TokenAudience;
};

export type AuthSession = {
  id: string;
  userId: string;
  familyId: string;
  refreshTokenHash: string;
  replacedById: string | null;
  ip: string | null;
  userAgent: string | null;
  expiresAt: Date;
  revokedAt: Date | null;
  lastUsedAt: Date;
  createdAt: Date;
};

export type AuthOtpCode = {
  id: string;
  codeHash: string;
  attempts: number;
};

export type AuthPlanLimits = {
  schools: number;
  vehicles: number;
  students: number;
  users: number;
  smsCredits: number;
  retentionDays: number;
};

export type AuthCreateOrganizationInput = {
  slug: string;
  name: string;
  industry: Industry;
  enabledModules: IndustryModule[];
  status: OrgStatus;
  contactEmail: string | null;
  contactPhone: string | null;
  statusReason: string | null;
  logoUrl: string | null;
};

export type AuthCreateTenantUserInput = {
  organizationId: string;
  name: string;
  email: string | null;
  phone: string | null;
  passwordHash: string | null;
  status: UserStatus;
  persona: TenantPersona;
  scope: UserScope;
  schoolIds: string[];
  permissions: string[];
  tokenVersion: number;
  inviteTokenHash?: string | null;
  inviteExpiresAt?: Date | null;
};

export type AuthCreatePlatformUserInput = {
  name: string;
  email: string;
  passwordHash: string;
  status: UserStatus;
  role: PlatformUserRole;
  permissions: string[];
  tokenVersion: number;
};

export type AuthCreateSessionInput = {
  id: string;
  userId: string;
  audience: TokenAudience;
  familyId: string;
  refreshTokenHash: string;
  ip: string | null;
  userAgent: string | null;
  expiresAt: Date;
  lastUsedAt: Date;
};

export type AuthCreatePlanInput = {
  name: string;
  limits: AuthPlanLimits;
  featureKeys: string[];
  isActive: boolean;
};

export type AuthCreateTrialSubscriptionInput = {
  organizationId: string;
  planId: string;
  startDate: string;
};

/** Persistence port — TypeORM today, any store later. No query-engine types here. */
export interface AuthStore {
  findTenantUserByEmail(email: string): Promise<AuthTenantUser | null>;
  findTenantUserByPhone(phone: string): Promise<AuthTenantUser | null>;
  findActiveRiderByPhone(phone: string): Promise<AuthTenantUser | null>;
  findTenantUserById(id: string): Promise<AuthTenantUser | null>;
  requireTenantUserById(id: string): Promise<AuthTenantUser>;
  findInvitedUserByTokenHash(tokenHash: string): Promise<AuthTenantUser | null>;
  acceptInvite(userId: string, passwordHash: string): Promise<AuthTenantUser>;
  updateTenantPassword(userId: string, passwordHash: string): Promise<void>;

  findPlatformUserByEmail(email: string): Promise<AuthPlatformUser | null>;
  findPlatformUserById(id: string): Promise<AuthPlatformUser | null>;
  requirePlatformUserById(id: string): Promise<AuthPlatformUser>;
  updatePlatformPassword(userId: string, passwordHash: string): Promise<void>;
  updatePlatformSuperAdmin(
    id: string,
    input: { name: string; passwordHash: string; permissions: string[] },
  ): Promise<void>;
  createPlatformUser(input: AuthCreatePlatformUserInput): Promise<void>;

  createPasswordReset(input: {
    userId: string;
    audience: TokenAudience;
    tokenHash: string;
    expiresAt: Date;
  }): Promise<void>;
  findValidPasswordReset(tokenHash: string): Promise<AuthPasswordReset | null>;
  consumePasswordReset(id: string): Promise<void>;

  findSessionById(id: string): Promise<AuthSession | null>;
  findActiveSession(sessionId: string): Promise<AuthSession | null>;
  createSession(input: AuthCreateSessionInput): Promise<void>;
  revokeSession(sessionId: string): Promise<void>;
  revokeSessionFamily(familyId: string): Promise<void>;
  revokeAllSessionsForUser(userId: string, audience: TokenAudience): Promise<void>;
  markSessionRevoked(sessionId: string): Promise<void>;
  markSessionReplaced(sessionId: string, nextId: string): Promise<void>;
  listActiveSessions(userId: string, audience: TokenAudience): Promise<AuthSession[]>;
  findTenantTokenVersion(userId: string): Promise<number | null>;
  findPlatformTokenVersion(userId: string): Promise<number | null>;

  createOtpCode(input: { phone: string; codeHash: string; expiresAt: Date }): Promise<void>;
  findLatestLiveOtp(phone: string): Promise<AuthOtpCode | null>;
  recordOtpAttempt(id: string, attempts: number): Promise<void>;
  consumeOtpCode(id: string, attempts: number): Promise<void>;

  countOrganizations(): Promise<number>;
  countPlans(): Promise<number>;
  countSubscriptionsForOrg(organizationId: string): Promise<number>;
  createOrganization(input: AuthCreateOrganizationInput): Promise<AuthOrganization>;
  createTenantUser(input: AuthCreateTenantUserInput): Promise<void>;
  findPlanByName(name: string): Promise<{ id: string } | null>;
  createPlan(input: AuthCreatePlanInput): Promise<{ id: string }>;
  createTrialSubscription(input: AuthCreateTrialSubscriptionInput): Promise<void>;
  findOrganizationBySlug(slug: string): Promise<AuthOrganization | null>;
}
