import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, MoreThan, Repository } from 'typeorm';
import { RIDER_PERSONA_VALUES } from '../../../common/constants/user.constants.js';
import { OrganizationEntity } from '../../../database/entities/organization.entity.js';
import { OtpCodeEntity } from '../../../database/entities/otp-code.entity.js';
import { PasswordResetEntity } from '../../../database/entities/password-reset.entity.js';
import { PlanEntity } from '../../../database/entities/plan.entity.js';
import { PlatformUserEntity } from '../../../database/entities/platform-user.entity.js';
import { SubscriptionEntity } from '../../../database/entities/subscription.entity.js';
import { UserSessionEntity } from '../../../database/entities/user-session.entity.js';
import { UserEntity } from '../../../database/entities/user.entity.js';
import type {
  AuthCreateOrganizationInput,
  AuthCreatePlanInput,
  AuthCreatePlatformUserInput,
  AuthCreateSessionInput,
  AuthCreateTenantUserInput,
  AuthCreateTrialSubscriptionInput,
  AuthOrganization,
  AuthOtpCode,
  AuthPasswordReset,
  AuthPlatformUser,
  AuthSession,
  AuthStore,
  AuthTenantUser,
} from './auth.store.js';

@Injectable()
export class TypeOrmAuthStore implements AuthStore {
  constructor(
    @InjectRepository(UserEntity) private readonly users: Repository<UserEntity>,
    @InjectRepository(PlatformUserEntity) private readonly platformUsers: Repository<PlatformUserEntity>,
    @InjectRepository(OrganizationEntity) private readonly orgs: Repository<OrganizationEntity>,
    @InjectRepository(PasswordResetEntity) private readonly resets: Repository<PasswordResetEntity>,
    @InjectRepository(UserSessionEntity) private readonly sessions: Repository<UserSessionEntity>,
    @InjectRepository(OtpCodeEntity) private readonly codes: Repository<OtpCodeEntity>,
    @InjectRepository(PlanEntity) private readonly plans: Repository<PlanEntity>,
    @InjectRepository(SubscriptionEntity) private readonly subscriptions: Repository<SubscriptionEntity>,
  ) {}

  async findTenantUserByEmail(email: string): Promise<AuthTenantUser | null> {
    const row = await this.users.findOne({ where: { email } });
    return row ? this.toTenantUser(row) : null;
  }

  async findTenantUserByPhone(phone: string): Promise<AuthTenantUser | null> {
    const row = await this.users.findOne({ where: { phone } });
    return row ? this.toTenantUser(row) : null;
  }

  async findActiveRiderByPhone(phone: string): Promise<AuthTenantUser | null> {
    const row = await this.users.findOne({
      where: { phone, persona: In([...RIDER_PERSONA_VALUES]), status: 'ACTIVE' },
    });
    return row ? this.toTenantUser(row) : null;
  }

  async findTenantUserById(id: string): Promise<AuthTenantUser | null> {
    const row = await this.users.findOneBy({ id });
    if (!row) return null;
    const organization = row.organization ?? (await this.orgs.findOneBy({ id: row.organizationId }));
    return this.toTenantUser(row, organization);
  }

  async requireTenantUserById(id: string): Promise<AuthTenantUser> {
    const row = await this.users.findOneByOrFail({ id });
    return this.toTenantUser(row);
  }

  async findInvitedUserByTokenHash(tokenHash: string): Promise<AuthTenantUser | null> {
    const row = await this.users.findOne({
      where: { inviteTokenHash: tokenHash, status: 'INVITED' },
    });
    return row ? this.toTenantUser(row) : null;
  }

  async acceptInvite(userId: string, passwordHash: string): Promise<AuthTenantUser> {
    const user = await this.users.findOneByOrFail({ id: userId });
    user.passwordHash = passwordHash;
    user.status = 'ACTIVE';
    user.inviteTokenHash = null;
    user.inviteExpiresAt = null;
    await this.users.save(user);
    return this.toTenantUser(user);
  }

  async updateTenantPassword(userId: string, passwordHash: string): Promise<void> {
    const tenantUser = await this.users.findOneBy({ id: userId });
    if (!tenantUser) return;
    tenantUser.passwordHash = passwordHash;
    tenantUser.tokenVersion += 1;
    await this.users.save(tenantUser);
  }

  async findPlatformUserByEmail(email: string): Promise<AuthPlatformUser | null> {
    const row = await this.platformUsers.findOne({ where: { email } });
    return row ? this.toPlatformUser(row) : null;
  }

  async findPlatformUserById(id: string): Promise<AuthPlatformUser | null> {
    const row = await this.platformUsers.findOneBy({ id });
    return row ? this.toPlatformUser(row) : null;
  }

  async requirePlatformUserById(id: string): Promise<AuthPlatformUser> {
    const row = await this.platformUsers.findOneByOrFail({ id });
    return this.toPlatformUser(row);
  }

  async updatePlatformPassword(userId: string, passwordHash: string): Promise<void> {
    const platformUser = await this.platformUsers.findOneBy({ id: userId });
    if (!platformUser) return;
    platformUser.passwordHash = passwordHash;
    platformUser.tokenVersion += 1;
    await this.platformUsers.save(platformUser);
  }

  async updatePlatformSuperAdmin(
    id: string,
    input: { name: string; passwordHash: string; permissions: string[] },
  ): Promise<void> {
    const existing = await this.platformUsers.findOneBy({ id });
    if (!existing) return;
    existing.name = input.name;
    existing.passwordHash = input.passwordHash;
    existing.status = 'ACTIVE';
    existing.role = 'SA';
    existing.permissions = input.permissions;
    await this.platformUsers.save(existing);
  }

  async createPlatformUser(input: AuthCreatePlatformUserInput): Promise<void> {
    await this.platformUsers.save(this.platformUsers.create(input));
  }

  async createPasswordReset(input: {
    userId: string;
    audience: AuthPasswordReset['audience'];
    tokenHash: string;
    expiresAt: Date;
  }): Promise<void> {
    await this.resets.save(
      this.resets.create({
        userId: input.userId,
        audience: input.audience,
        tokenHash: input.tokenHash,
        expiresAt: input.expiresAt,
        consumedAt: null,
      }),
    );
  }

  async findValidPasswordReset(tokenHash: string): Promise<AuthPasswordReset | null> {
    const row = await this.resets.findOne({
      where: {
        tokenHash,
        consumedAt: IsNull(),
        expiresAt: MoreThan(new Date()),
      },
    });
    if (!row) return null;
    return { id: row.id, userId: row.userId, audience: row.audience };
  }

  async consumePasswordReset(id: string): Promise<void> {
    const row = await this.resets.findOneBy({ id });
    if (!row) return;
    row.consumedAt = new Date();
    await this.resets.save(row);
  }

  async findSessionById(id: string): Promise<AuthSession | null> {
    const row = await this.sessions.findOne({ where: { id } });
    return row ? this.toSession(row) : null;
  }

  async findActiveSession(sessionId: string): Promise<AuthSession | null> {
    const row = await this.sessions.findOne({
      where: { id: sessionId, revokedAt: IsNull(), expiresAt: MoreThan(new Date()) },
    });
    return row ? this.toSession(row) : null;
  }

  async createSession(input: AuthCreateSessionInput): Promise<void> {
    await this.sessions.save(
      this.sessions.create({
        id: input.id,
        userId: input.userId,
        audience: input.audience,
        familyId: input.familyId,
        refreshTokenHash: input.refreshTokenHash,
        replacedById: null,
        ip: input.ip,
        userAgent: input.userAgent,
        expiresAt: input.expiresAt,
        revokedAt: null,
        lastUsedAt: input.lastUsedAt,
      }),
    );
  }

  async revokeSession(sessionId: string): Promise<void> {
    await this.sessions.update({ id: sessionId, revokedAt: IsNull() }, { revokedAt: new Date() });
  }

  async revokeSessionFamily(familyId: string): Promise<void> {
    await this.sessions.update({ familyId, revokedAt: IsNull() }, { revokedAt: new Date() });
  }

  async revokeAllSessionsForUser(userId: string, audience: AuthCreateSessionInput['audience']): Promise<void> {
    await this.sessions.update({ userId, audience, revokedAt: IsNull() }, { revokedAt: new Date() });
  }

  async markSessionRevoked(sessionId: string): Promise<void> {
    const current = await this.sessions.findOne({ where: { id: sessionId } });
    if (!current) return;
    current.revokedAt = new Date();
    await this.sessions.save(current);
  }

  async markSessionReplaced(sessionId: string, nextId: string): Promise<void> {
    const current = await this.sessions.findOne({ where: { id: sessionId } });
    if (!current) return;
    current.revokedAt = new Date();
    current.replacedById = nextId;
    await this.sessions.save(current);
  }

  async listActiveSessions(userId: string, audience: AuthCreateSessionInput['audience']): Promise<AuthSession[]> {
    const rows = await this.sessions.find({
      where: { userId, audience, revokedAt: IsNull(), expiresAt: MoreThan(new Date()) },
      order: { lastUsedAt: 'DESC' },
    });
    return rows.map((row) => this.toSession(row));
  }

  async findTenantTokenVersion(userId: string): Promise<number | null> {
    const user = await this.users.findOneBy({ id: userId });
    return user?.tokenVersion ?? null;
  }

  async findPlatformTokenVersion(userId: string): Promise<number | null> {
    const user = await this.platformUsers.findOneBy({ id: userId });
    return user?.tokenVersion ?? null;
  }

  async createOtpCode(input: { phone: string; codeHash: string; expiresAt: Date }): Promise<void> {
    await this.codes.save(
      this.codes.create({
        phone: input.phone,
        codeHash: input.codeHash,
        expiresAt: input.expiresAt,
        attempts: 0,
        consumedAt: null,
      }),
    );
  }

  async findLatestLiveOtp(phone: string): Promise<AuthOtpCode | null> {
    const row = await this.codes.findOne({
      where: { phone, consumedAt: IsNull(), expiresAt: MoreThan(new Date()) },
      order: { createdAt: 'DESC' },
    });
    if (!row) return null;
    return { id: row.id, codeHash: row.codeHash, attempts: row.attempts };
  }

  async recordOtpAttempt(id: string, attempts: number): Promise<void> {
    const row = await this.codes.findOneBy({ id });
    if (!row) return;
    row.attempts = attempts;
    await this.codes.save(row);
  }

  async consumeOtpCode(id: string, attempts: number): Promise<void> {
    const row = await this.codes.findOneBy({ id });
    if (!row) return;
    row.attempts = attempts;
    row.consumedAt = new Date();
    await this.codes.save(row);
  }

  countOrganizations(): Promise<number> {
    return this.orgs.count();
  }

  countPlans(): Promise<number> {
    return this.plans.count();
  }

  countSubscriptionsForOrg(organizationId: string): Promise<number> {
    return this.subscriptions.count({ where: { organizationId } });
  }

  async createOrganization(input: AuthCreateOrganizationInput): Promise<AuthOrganization> {
    const org = await this.orgs.save(this.orgs.create(input));
    return this.toOrganization(org);
  }

  async createTenantUser(input: AuthCreateTenantUserInput): Promise<void> {
    await this.users.save(this.users.create(input));
  }

  async findPlanByName(name: string): Promise<{ id: string } | null> {
    const row = await this.plans.findOne({ where: { name } });
    return row ? { id: row.id } : null;
  }

  async createPlan(input: AuthCreatePlanInput): Promise<{ id: string }> {
    const plan = await this.plans.save(this.plans.create(input));
    return { id: plan.id };
  }

  async createTrialSubscription(input: AuthCreateTrialSubscriptionInput): Promise<void> {
    await this.subscriptions.save(
      this.subscriptions.create({
        organizationId: input.organizationId,
        planId: input.planId,
        cycle: 'MONTHLY',
        kind: 'TRIAL',
        status: 'TRIAL',
        startDate: input.startDate,
        endDate: null,
      }),
    );
  }

  async findOrganizationBySlug(slug: string): Promise<AuthOrganization | null> {
    const row = await this.orgs.findOneBy({ slug });
    return row ? this.toOrganization(row) : null;
  }

  private toTenantUser(row: UserEntity, organization = row.organization): AuthTenantUser {
    return {
      id: row.id,
      organizationId: row.organizationId,
      name: row.name,
      email: row.email,
      phone: row.phone,
      passwordHash: row.passwordHash,
      status: row.status,
      persona: row.persona,
      scope: row.scope,
      schoolIds: row.schoolIds ?? [],
      permissions: row.permissions ?? [],
      tokenVersion: row.tokenVersion,
      preferredLanguage: row.preferredLanguage ?? 'en',
      inviteTokenHash: row.inviteTokenHash,
      inviteExpiresAt: row.inviteExpiresAt,
      organization: organization ? this.toOrganization(organization) : null,
    };
  }

  private toPlatformUser(row: PlatformUserEntity): AuthPlatformUser {
    return {
      id: row.id,
      name: row.name,
      email: row.email,
      passwordHash: row.passwordHash,
      status: row.status,
      permissions: row.permissions ?? [],
      tokenVersion: row.tokenVersion,
    };
  }

  private toOrganization(row: OrganizationEntity): AuthOrganization {
    return {
      id: row.id,
      slug: row.slug,
      industry: row.industry ?? 'SCHOOL',
      enabledModules: row.enabledModules ?? [],
      status: row.status,
    };
  }

  private toSession(row: UserSessionEntity): AuthSession {
    return {
      id: row.id,
      userId: row.userId,
      familyId: row.familyId,
      refreshTokenHash: row.refreshTokenHash,
      replacedById: row.replacedById,
      ip: row.ip,
      userAgent: row.userAgent,
      expiresAt: row.expiresAt,
      revokedAt: row.revokedAt,
      lastUsedAt: row.lastUsedAt,
      createdAt: row.createdAt,
    };
  }
}
