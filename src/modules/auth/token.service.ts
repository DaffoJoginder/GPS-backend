import jwt from "jsonwebtoken";
import { getConfig } from "../../config.js";
import {
  AUDIENCES,
  type AccessTokenClaims,
  type AccessTokenVerifier,
  type Audience,
} from "../../core/authorization/index.js";

/** Signs and verifies access JWTs (HS256, `aud` = tenant | platform). Refresh tokens are opaque, see SessionService. */
export class TokenService implements AccessTokenVerifier {
  signAccessToken(claims: AccessTokenClaims): string {
    const { auth } = getConfig();
    const payload: Record<string, unknown> = { sid: claims.sid, tv: claims.tv };
    if (claims.org) {
      payload.org = claims.org;
    }
    return jwt.sign(payload, auth.jwtAccessSecret, {
      algorithm: "HS256",
      subject: claims.sub,
      audience: claims.aud,
      issuer: auth.jwtIssuer,
      expiresIn: auth.accessTokenTtlSeconds,
    });
  }

  verifyAccessToken(token: string): AccessTokenClaims {
    const { auth } = getConfig();
    const payload = jwt.verify(token, auth.jwtAccessSecret, {
      algorithms: ["HS256"],
      issuer: auth.jwtIssuer,
      audience: [...AUDIENCES],
    });
    if (typeof payload === "string") {
      throw new Error("Unexpected token payload");
    }
    const { sub, aud, sid, tv, org, exp } = payload as Record<string, unknown>;
    if (
      typeof sub !== "string" ||
      typeof sid !== "string" ||
      typeof tv !== "number" ||
      !AUDIENCES.includes(aud as Audience) ||
      (aud === "tenant" && typeof org !== "string")
    ) {
      throw new Error("Malformed access token claims");
    }
    return {
      sub,
      aud: aud as Audience,
      sid,
      tv,
      org: typeof org === "string" ? org : undefined,
      exp: typeof exp === "number" ? exp : undefined,
    };
  }
}
