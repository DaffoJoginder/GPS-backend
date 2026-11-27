import { Inject, Injectable, forwardRef } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import type { Request } from 'express';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { COOKIE_ACCESS_TOKEN, TOKEN_AUDIENCE } from '../../../common/constants/auth.constants.js';
import { modulesForIndustry } from '../../../common/constants/industry.constants.js';
import { AuthErrorCodes } from '../../../common/constants/error-codes.js';
import { AppError } from '../../../common/errors/app.error.js';
import type { AuthenticatedUser, UserScope } from '../../../common/types/authenticated-user.js';
import type { PermissionCode } from '../../../common/constants/permissions.js';
import { AbilityService } from '../../access/services/ability.service.js';
import { AUTH_STORE, type AuthStore } from '../persistence/auth.store.js';
import { SessionService } from '../services/session.service.js';
import type { AccessTokenClaims } from '../services/token.service.js';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor(
    config: ConfigService,
    @Inject(AUTH_STORE) private readonly store: AuthStore,
    private readonly sessions: SessionService,
    @Inject(forwardRef(() => AbilityService)) private readonly abilities: AbilityService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromExtractors([
        (req: Request) => req.cookies?.[COOKIE_ACCESS_TOKEN] ?? null,
      ]),
      secretOrKey: config.get<string>('jwt.accessSecret')!,
      issuer: config.get<string>('jwt.issuer'),
      ignoreExpiration: false,
    });
  }

  async validate(claims: AccessTokenClaims): Promise<AuthenticatedUser> {
    const session = await this.sessions.findActive(claims.sid);
    if (!session) {
      throw AppError.unauthorized(AuthErrorCodes.TOKEN_INVALID, 'Session is no longer valid');
    }

    if (claims.aud === TOKEN_AUDIENCE.PLATFORM) {
      const user = await this.store.findPlatformUserById(claims.sub);
      if (!user || user.status !== 'ACTIVE' || user.tokenVersion !== claims.tv) {
        throw AppError.unauthorized(AuthErrorCodes.TOKEN_INVALID, 'Session is no longer valid');
      }
      return {
        userId: user.id,
        audience: TOKEN_AUDIENCE.PLATFORM,
        scope: 'ORG',
        schoolIds: [],
        permissions: user.permissions as PermissionCode[],
        sessionId: claims.sid,
        tokenVersion: user.tokenVersion,
        isPlatform: true,
      };
    }

    const user = await this.store.findTenantUserById(claims.sub);
    if (!user || user.status !== 'ACTIVE' || user.tokenVersion !== claims.tv) {
      throw AppError.unauthorized(AuthErrorCodes.TOKEN_INVALID, 'Session is no longer valid');
    }

    const org = user.organization;
    if (!org || org.status === 'SUSPENDED' || org.status === 'CANCELLED') {
      throw AppError.forbidden(AuthErrorCodes.ORG_SUSPENDED, 'This organization is not active');
    }

    const ability = await this.abilities.get(user.id);

    const industry = org.industry ?? 'SCHOOL';
    return {
      userId: user.id,
      audience: TOKEN_AUDIENCE.TENANT,
      organizationId: user.organizationId,
      industry,
      enabledModules: org.enabledModules?.length ? org.enabledModules : modulesForIndustry(industry),
      scope: ability.scope as UserScope,
      schoolIds: ability.schoolIds ?? [],
      permissions: ability.permissions as PermissionCode[],
      sessionId: claims.sid,
      tokenVersion: user.tokenVersion,
      isPlatform: false,
    };
  }
}
