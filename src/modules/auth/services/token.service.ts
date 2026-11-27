import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { CookieOptions, Response } from 'express';
import {
  ACCESS_TOKEN_TTL,
  COOKIE_ACCESS_TOKEN,
  COOKIE_REFRESH_TOKEN,
  REFRESH_TOKEN_TTL_PARENT,
  REFRESH_TOKEN_TTL_STAFF,
  TOKEN_AUDIENCE,
  type TokenAudience,
} from '../../../common/constants/auth.constants.js';

export interface AccessTokenClaims {
  sub: string;
  aud: TokenAudience;
  org?: string;
  sid: string;
  tv: number;
}

@Injectable()
export class TokenService {
  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  signAccessToken(claims: AccessTokenClaims) {
    return this.jwt.signAsync(claims, {
      secret: this.config.get<string>('jwt.accessSecret'),
      issuer: this.config.get<string>('jwt.issuer'),
      expiresIn: ACCESS_TOKEN_TTL,
    });
  }

  signRefreshToken(claims: AccessTokenClaims, isParent: boolean) {
    return this.jwt.signAsync(claims, {
      secret: this.config.get<string>('jwt.refreshSecret'),
      issuer: this.config.get<string>('jwt.issuer'),
      expiresIn: isParent ? REFRESH_TOKEN_TTL_PARENT : REFRESH_TOKEN_TTL_STAFF,
    });
  }

  verifyRefreshToken(token: string) {
    return this.jwt.verifyAsync<AccessTokenClaims>(token, {
      secret: this.config.get<string>('jwt.refreshSecret'),
      issuer: this.config.get<string>('jwt.issuer'),
    });
  }

  /** Tokens never reach JS — httpOnly, Secure, SameSite=Lax, domain-scoped. */
  setAuthCookies(res: Response, accessToken: string, refreshToken: string, isParent: boolean) {
    res.cookie(COOKIE_ACCESS_TOKEN, accessToken, this.cookieOptions(15 * 60 * 1000));
    res.cookie(
      COOKIE_REFRESH_TOKEN,
      refreshToken,
      this.cookieOptions((isParent ? 30 : 7) * 24 * 60 * 60 * 1000),
    );
  }

  clearAuthCookies(res: Response) {
    const { maxAge, ...options } = this.cookieOptions(0);
    void maxAge;
    res.clearCookie(COOKIE_ACCESS_TOKEN, options);
    res.clearCookie(COOKIE_REFRESH_TOKEN, options);
  }

  private cookieOptions(maxAge: number): CookieOptions {
    const env = this.config.get<string>('app.env');
    const domain = this.config.get<string>('app.cookieDomain');
    // Browsers ignore Domain=.localhost; omit it in local dev so cookies stick.
    const scoped =
      domain && env !== 'development' && !domain.includes('localhost') ? { domain } : {};

    return {
      httpOnly: true,
      secure: env !== 'development',
      sameSite: 'lax',
      ...scoped,
      path: '/',
      maxAge,
    };
  }

  static audienceFor(isPlatform: boolean): TokenAudience {
    return isPlatform ? TOKEN_AUDIENCE.PLATFORM : TOKEN_AUDIENCE.TENANT;
  }
}
