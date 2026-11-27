import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';
import { COOKIE_REFRESH_TOKEN, TOKEN_AUDIENCE, type TokenAudience } from '../../../common/constants/auth.constants.js';
import { AuthErrorCodes } from '../../../common/constants/error-codes.js';
import { AppError } from '../../../common/errors/app.error.js';
import { sha256 } from '../../../common/utils/crypto.util.js';
import { AUTH_STORE, type AuthStore } from '../persistence/auth.store.js';
import { TokenService, type AccessTokenClaims } from './token.service.js';

export interface SessionSubject {
  userId: string;
  audience: TokenAudience;
  organizationId?: string;
  tokenVersion: number;
  isParent: boolean;
}

@Injectable()
export class SessionService {
  constructor(
    @Inject(AUTH_STORE) private readonly store: AuthStore,
    private readonly tokens: TokenService,
  ) {}

  async issue(subject: SessionSubject, req: Request, res: Response) {
    const sessionId = randomUUID();
    const familyId = randomUUID();
    await this.persistAndSetCookies(subject, sessionId, familyId, req, res);
  }

  async rotate(req: Request, res: Response): Promise<{ expiresIn: number }> {
    const raw = req.cookies?.[COOKIE_REFRESH_TOKEN] as string | undefined;
    if (!raw) {
      throw AppError.unauthorized(AuthErrorCodes.TOKEN_INVALID, 'Refresh token is missing');
    }

    let claims: AccessTokenClaims;
    try {
      claims = await this.tokens.verifyRefreshToken(raw);
    } catch {
      throw AppError.unauthorized(AuthErrorCodes.TOKEN_INVALID, 'Refresh token is invalid');
    }

    const current = await this.store.findSessionById(claims.sid);
    if (!current) {
      throw AppError.unauthorized(AuthErrorCodes.TOKEN_INVALID, 'Session is no longer valid');
    }

    if (current.revokedAt) {
      if (current.replacedById) {
        await this.revokeFamily(current.familyId);
        throw AppError.unauthorized(
          AuthErrorCodes.REFRESH_REUSE_DETECTED,
          'Session revoked. Please sign in again.',
        );
      }
      throw AppError.unauthorized(AuthErrorCodes.TOKEN_INVALID, 'Session is no longer valid');
    }

    if (current.refreshTokenHash !== sha256(raw)) {
      await this.revokeFamily(current.familyId);
      throw AppError.unauthorized(
        AuthErrorCodes.REFRESH_REUSE_DETECTED,
        'Session revoked. Please sign in again.',
      );
    }

    if (current.expiresAt.getTime() <= Date.now()) {
      await this.store.markSessionRevoked(current.id);
      throw AppError.unauthorized(AuthErrorCodes.TOKEN_EXPIRED, 'Refresh token has expired');
    }

    const nextId = randomUUID();
    const isParent =
      (current.expiresAt.getTime() - current.createdAt.getTime()) > 14 * 24 * 60 * 60 * 1000;

    const liveTv = await this.liveTokenVersion(claims);

    await this.persistAndSetCookies(
      {
        userId: claims.sub,
        audience: claims.aud,
        organizationId: claims.org,
        tokenVersion: liveTv,
        isParent,
      },
      nextId,
      current.familyId,
      req,
      res,
    );

    await this.store.markSessionReplaced(current.id, nextId);

    return { expiresIn: 900 };
  }

  revoke(sessionId: string) {
    return this.store.revokeSession(sessionId);
  }

  revokeFamily(familyId: string) {
    return this.store.revokeSessionFamily(familyId);
  }

  revokeAllForUser(userId: string, audience: TokenAudience) {
    return this.store.revokeAllSessionsForUser(userId, audience);
  }

  async listActive(userId: string, audience: TokenAudience, currentSessionId: string) {
    const rows = await this.store.listActiveSessions(userId, audience);

    return {
      data: rows.map((row) => ({
        id: row.id,
        current: row.id === currentSessionId,
        ip: row.ip,
        userAgent: row.userAgent,
        createdAt: row.createdAt.toISOString(),
        lastUsedAt: row.lastUsedAt.toISOString(),
        expiresAt: row.expiresAt.toISOString(),
      })),
      meta: { page: 1, limit: rows.length, total: rows.length },
    };
  }

  findActive(sessionId: string) {
    return this.store.findActiveSession(sessionId);
  }

  /** Role/permission changes bump token_version; refresh must pick up the live value. */
  private async liveTokenVersion(claims: AccessTokenClaims): Promise<number> {
    if (claims.aud === TOKEN_AUDIENCE.PLATFORM) {
      const tokenVersion = await this.store.findPlatformTokenVersion(claims.sub);
      return tokenVersion ?? claims.tv;
    }
    const tokenVersion = await this.store.findTenantTokenVersion(claims.sub);
    return tokenVersion ?? claims.tv;
  }

  private async persistAndSetCookies(
    subject: SessionSubject,
    sessionId: string,
    familyId: string,
    req: Request,
    res: Response,
  ) {
    const claims: AccessTokenClaims = {
      sub: subject.userId,
      aud: subject.audience,
      org: subject.organizationId,
      sid: sessionId,
      tv: subject.tokenVersion,
    };

    const [accessToken, refreshToken] = await Promise.all([
      this.tokens.signAccessToken(claims),
      this.tokens.signRefreshToken(claims, subject.isParent),
    ]);

    const now = new Date();
    const days = subject.isParent ? 30 : 7;
    await this.store.createSession({
      id: sessionId,
      userId: subject.userId,
      audience: subject.audience,
      familyId,
      refreshTokenHash: sha256(refreshToken),
      ip: req.ip ?? null,
      userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
      expiresAt: new Date(now.getTime() + days * 24 * 60 * 60 * 1000),
      lastUsedAt: now,
    });

    this.tokens.setAuthCookies(res, accessToken, refreshToken, subject.isParent);
  }
}
