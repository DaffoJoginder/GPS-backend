import { Inject, Injectable } from '@nestjs/common';
import type { Request, Response } from 'express';
import { TOKEN_AUDIENCE } from '../../../common/constants/auth.constants.js';
import { labelsForIndustry, modulesForIndustry } from '../../../common/constants/industry.constants.js';
import { AuthErrorCodes } from '../../../common/constants/error-codes.js';
import {
  isRiderPersona,
  normalizePersona,
  RESET_TOKEN_TTL_MINUTES,
} from '../../../common/constants/user.constants.js';
import { AppError } from '../../../common/errors/app.error.js';
import type { AuthenticatedUser } from '../../../common/types/authenticated-user.js';
import { parseIdentifier, randomToken, sha256 } from '../../../common/utils/crypto.util.js';
import { AcceptInviteDto, ForgotPasswordDto, ResetPasswordDto } from '../dto/password.dto.js';
import { LoginDto } from '../dto/login.dto.js';
import { RequestOtpDto, VerifyOtpDto } from '../dto/otp.dto.js';
import {
  AUTH_STORE,
  type AuthOrganization,
  type AuthPlatformUser,
  type AuthStore,
  type AuthTenantUser,
} from '../persistence/auth.store.js';
import { LockoutService } from './lockout.service.js';
import { MessagingService } from './messaging.service.js';
import { OtpService } from './otp.service.js';
import { PasswordService } from './password.service.js';
import { SessionService } from './session.service.js';
import { TokenService } from './token.service.js';

@Injectable()
export class AuthService {
  constructor(
    @Inject(AUTH_STORE) private readonly store: AuthStore,
    private readonly tokens: TokenService,
    private readonly passwords: PasswordService,
    private readonly otp: OtpService,
    private readonly sessions: SessionService,
    private readonly lockout: LockoutService,
    private readonly messaging: MessagingService,
  ) {}

  /** AUTH-01 — verify credentials, check org + user status, issue cookies. */
  async login(dto: LoginDto, req: Request, res: Response) {
    const identifier = parseIdentifier(dto.identifier);
    const orgSlug = dto.orgSlug?.trim().toLowerCase();
    const bucket = `tenant:${orgSlug ?? '_'}:${identifier.value}`;
    await this.lockout.assertNotLocked(bucket);

    const user = await this.findTenantUser(identifier);
    if (!user) {
      await this.lockout.recordFailure(bucket);
      throw this.invalidCredentials();
    }

    if (orgSlug && user.organization?.slug !== orgSlug) {
      throw AppError.forbidden(
        AuthErrorCodes.TENANT_MISMATCH,
        'This account does not belong to this workspace',
      );
    }

    this.assertOrgAllowsLogin(user.organization);
    this.assertUserActive(user);

    if (!user.passwordHash || isRiderPersona(user.persona)) {
      await this.lockout.recordFailure(bucket);
      throw this.invalidCredentials();
    }

    const ok = await this.passwords.verify(user.passwordHash, dto.password);
    if (!ok) {
      await this.lockout.recordFailure(bucket);
      throw this.invalidCredentials();
    }

    await this.lockout.clear(bucket);
    await this.sessions.issue(
      {
        userId: user.id,
        audience: TOKEN_AUDIENCE.TENANT,
        organizationId: user.organizationId,
        tokenVersion: user.tokenVersion,
        isParent: false,
      },
      req,
      res,
    );

    return this.tenantSession(user);
  }

  /** AUTH-02 — platform_users only, aud=platform. */
  async platformLogin(dto: LoginDto, req: Request, res: Response) {
    const identifier = parseIdentifier(dto.identifier);
    const bucket = `platform:${identifier.value}`;
    await this.lockout.assertNotLocked(bucket);

    if (identifier.kind !== 'email') {
      await this.lockout.recordFailure(bucket);
      throw this.invalidCredentials();
    }

    const user = await this.store.findPlatformUserByEmail(identifier.value);
    if (!user || user.status !== 'ACTIVE') {
      await this.lockout.recordFailure(bucket);
      throw this.invalidCredentials();
    }

    const ok = await this.passwords.verify(user.passwordHash, dto.password);
    if (!ok) {
      await this.lockout.recordFailure(bucket);
      throw this.invalidCredentials();
    }

    await this.lockout.clear(bucket);
    await this.sessions.issue(
      {
        userId: user.id,
        audience: TOKEN_AUDIENCE.PLATFORM,
        tokenVersion: user.tokenVersion,
        isParent: false,
      },
      req,
      res,
    );

    return this.platformSession(user);
  }

  /** AUTH-03 */
  async requestOtp(dto: RequestOtpDto) {
    const phone = parseIdentifier(dto.phone).value;
    await this.otp.assertSendAllowed(phone);

    const parent = await this.store.findActiveRiderByPhone(phone);

    if (parent) {
      this.assertOrgAllowsLogin(parent.organization);
      const issued = await this.otp.issue(phone);
      this.messaging.sendOtp(phone, issued.code);
      return {
        sent: true,
        expiresInSeconds: issued.expiresInSeconds,
        resendAfterSeconds: issued.resendAfterSeconds,
      };
    }

    return { sent: true, expiresInSeconds: 300, resendAfterSeconds: 60 };
  }

  async verifyOtp(dto: VerifyOtpDto, req: Request, res: Response) {
    const phone = parseIdentifier(dto.phone).value;
    await this.otp.verify(phone, dto.code);

    const user = await this.store.findActiveRiderByPhone(phone);
    if (!user) {
      throw AppError.badRequest(AuthErrorCodes.OTP_INVALID, 'Incorrect code');
    }

    this.assertOrgAllowsLogin(user.organization);
    await this.sessions.issue(
      {
        userId: user.id,
        audience: TOKEN_AUDIENCE.TENANT,
        organizationId: user.organizationId,
        tokenVersion: user.tokenVersion,
        isParent: true,
      },
      req,
      res,
    );

    return this.tenantSession(user, '/parent');
  }

  /** AUTH-04 — rotate; reuse of a retired token revokes the session family. */
  refresh(req: Request, res: Response) {
    return this.sessions.rotate(req, res);
  }

  /** AUTH-05 */
  async logout(user: AuthenticatedUser, res: Response): Promise<void> {
    await this.sessions.revoke(user.sessionId);
    this.tokens.clearAuthCookies(res);
  }

  /** AUTH-06 */
  async forgotPassword(dto: ForgotPasswordDto) {
    const identifier = parseIdentifier(dto.identifier);
    const orgSlug = dto.orgSlug?.trim().toLowerCase();
    const user = await this.findTenantUser(identifier);

    if (
      user &&
      user.passwordHash &&
      user.status === 'ACTIVE' &&
      (!orgSlug || user.organization?.slug === orgSlug)
    ) {
      const token = randomToken();
      await this.store.createPasswordReset({
        userId: user.id,
        audience: TOKEN_AUDIENCE.TENANT,
        tokenHash: sha256(token),
        expiresAt: new Date(Date.now() + RESET_TOKEN_TTL_MINUTES * 60_000),
      });
      this.messaging.sendPasswordReset(identifier.value, token);
    }

    return { sent: true as const };
  }

  async resetPassword(dto: ResetPasswordDto) {
    this.passwords.assertStrength(dto.password);
    const row = await this.store.findValidPasswordReset(sha256(dto.token));
    if (!row) {
      throw AppError.badRequest(AuthErrorCodes.TOKEN_INVALID, 'This reset link is no longer valid');
    }

    const hash = await this.passwords.hash(dto.password);
    if (row.audience === TOKEN_AUDIENCE.PLATFORM) {
      await this.store.updatePlatformPassword(row.userId, hash);
    } else {
      await this.store.updateTenantPassword(row.userId, hash);
    }

    await this.sessions.revokeAllForUser(row.userId, row.audience);
    await this.store.consumePasswordReset(row.id);
    return { reset: true as const };
  }

  /** AUTH-07 */
  async acceptInvite(dto: AcceptInviteDto, req: Request, res: Response) {
    this.passwords.assertStrength(dto.password);
    const user = await this.store.findInvitedUserByTokenHash(sha256(dto.token));
    if (!user) {
      throw AppError.badRequest(AuthErrorCodes.INVITE_INVALID, 'This invite is no longer valid');
    }
    if (!user.inviteExpiresAt || user.inviteExpiresAt.getTime() <= Date.now()) {
      throw AppError.badRequest(AuthErrorCodes.INVITE_EXPIRED, 'This invite is no longer valid');
    }

    this.assertOrgAllowsLogin(user.organization);
    const accepted = await this.store.acceptInvite(user.id, await this.passwords.hash(dto.password));

    await this.sessions.issue(
      {
        userId: accepted.id,
        audience: TOKEN_AUDIENCE.TENANT,
        organizationId: accepted.organizationId,
        tokenVersion: accepted.tokenVersion,
        isParent: isRiderPersona(accepted.persona),
      },
      req,
      res,
    );

    return this.tenantSession(accepted);
  }

  async me(actor: AuthenticatedUser) {
    if (actor.isPlatform) {
      const user = await this.store.requirePlatformUserById(actor.userId);
      return this.platformSession(user).user;
    }
    const user = await this.store.requireTenantUserById(actor.userId);
    return {
      ...this.tenantSession(user).user,
      scope: actor.scope,
      schoolIds: actor.schoolIds,
      permissions: actor.permissions,
    };
  }

  /** AUTH-10 (P2) — implemented because sessions already persist. */
  listSessions(user: AuthenticatedUser) {
    return this.sessions.listActive(user.userId, user.audience, user.sessionId);
  }

  async revokeSession(user: AuthenticatedUser, sessionId: string): Promise<void> {
    const row = await this.sessions.findActive(sessionId);
    if (!row || row.userId !== user.userId) return;
    await this.sessions.revoke(sessionId);
  }

  private findTenantUser(identifier: { kind: 'email' | 'phone'; value: string }) {
    return identifier.kind === 'email'
      ? this.store.findTenantUserByEmail(identifier.value)
      : this.store.findTenantUserByPhone(identifier.value);
  }

  private assertOrgAllowsLogin(org: AuthOrganization | null) {
    if (!org || org.status === 'SUSPENDED' || org.status === 'CANCELLED') {
      throw AppError.forbidden(AuthErrorCodes.ORG_SUSPENDED, 'This organization is not active');
    }
  }

  private assertUserActive(user: AuthTenantUser | AuthPlatformUser) {
    if (user.status !== 'ACTIVE') {
      throw AppError.forbidden(AuthErrorCodes.ACCOUNT_INACTIVE, 'This account is not active');
    }
  }

  private invalidCredentials() {
    return AppError.unauthorized(AuthErrorCodes.INVALID_CREDENTIALS, 'Email or password is incorrect');
  }

  private tenantSession(user: AuthTenantUser, redirectTo = '/dashboard') {
    const industry = user.organization?.industry ?? 'SCHOOL';
    const enabledModules = user.organization?.enabledModules?.length
      ? user.organization.enabledModules
      : modulesForIndustry(industry);
    return {
      user: {
        id: user.id,
        name: user.name,
        email: user.email ?? undefined,
        phone: user.phone ?? undefined,
        audience: TOKEN_AUDIENCE.TENANT,
        organizationId: user.organizationId,
        organizationSlug: user.organization!.slug,
        industry,
        enabledModules,
        labels: labelsForIndustry(industry),
        scope: user.scope,
        schoolIds: user.schoolIds ?? [],
        permissions: user.permissions ?? [],
        isPlatform: false,
        persona: normalizePersona(user.persona),
        preferredLanguage: user.preferredLanguage ?? 'en',
      },
      redirectTo:
        isRiderPersona(user.persona)
          ? '/rider'
          : user.persona === 'DR' || user.persona === 'AT'
            ? '/field'
            : redirectTo,
      expiresIn: 900,
    };
  }

  private platformSession(user: AuthPlatformUser) {
    return {
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        audience: TOKEN_AUDIENCE.PLATFORM,
        scope: 'ORG' as const,
        schoolIds: [] as string[],
        permissions: user.permissions ?? [],
        isPlatform: true,
      },
      redirectTo: '/platform/organizations',
      expiresIn: 900,
    };
  }
}
