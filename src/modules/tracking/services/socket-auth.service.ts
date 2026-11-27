import { Inject, Injectable, forwardRef } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { COOKIE_ACCESS_TOKEN, TOKEN_AUDIENCE } from '../../../common/constants/auth.constants.js';
import type { PermissionCode } from '../../../common/constants/permissions.js';
import type { AuthenticatedUser, UserScope } from '../../../common/types/authenticated-user.js';
import { AbilityService } from '../../access/services/ability.service.js';
import { AUTH_STORE, type AuthStore } from '../../auth/persistence/auth.store.js';
import { SessionService } from '../../auth/services/session.service.js';
import type { AccessTokenClaims } from '../../auth/services/token.service.js';

@Injectable()
export class SocketAuthService {
  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly sessions: SessionService,
    @Inject(forwardRef(() => AbilityService)) private readonly abilities: AbilityService,
    @Inject(AUTH_STORE) private readonly auth: AuthStore,
  ) {}

  async fromCookieHeader(cookieHeader: string | undefined): Promise<AuthenticatedUser | null> {
    const token = readCookie(cookieHeader, COOKIE_ACCESS_TOKEN);
    if (!token) return null;
    try {
      const claims = await this.jwt.verifyAsync<AccessTokenClaims>(token, {
        secret: this.config.get<string>('jwt.accessSecret'),
        issuer: this.config.get<string>('jwt.issuer'),
      });
      return this.hydrate(claims);
    } catch {
      return null;
    }
  }

  private async hydrate(claims: AccessTokenClaims): Promise<AuthenticatedUser | null> {
    const session = await this.sessions.findActive(claims.sid);
    if (!session) return null;

    if (claims.aud === TOKEN_AUDIENCE.PLATFORM) {
      const user = await this.auth.findPlatformUserById(claims.sub);
      if (!user || user.status !== 'ACTIVE' || user.tokenVersion !== claims.tv) return null;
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

    const user = await this.auth.findTenantUserById(claims.sub);
    if (!user || user.status !== 'ACTIVE' || user.tokenVersion !== claims.tv) return null;
    const org = user.organization;
    if (!org || org.status === 'SUSPENDED' || org.status === 'CANCELLED') return null;
    const ability = await this.abilities.get(user.id);
    return {
      userId: user.id,
      audience: TOKEN_AUDIENCE.TENANT,
      organizationId: user.organizationId,
      scope: ability.scope as UserScope,
      schoolIds: ability.schoolIds ?? [],
      permissions: ability.permissions as PermissionCode[],
      sessionId: claims.sid,
      tokenVersion: user.tokenVersion,
      isPlatform: false,
    };
  }
}

function readCookie(header: string | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return decodeURIComponent(rest.join('='));
  }
  return null;
}
