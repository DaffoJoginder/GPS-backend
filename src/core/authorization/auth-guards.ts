import type { NextFunction, Request, RequestHandler, Response } from "express";
import { HttpError } from "../http/index.js";
import { MessageKey } from "../../i18n/message-keys.js";
import type {
  AccessTokenClaims,
  AccessTokenVerifier,
  Actor,
  ActorResolver,
  Audience,
} from "./actor.js";
import { extractBearerToken } from "./bearer-token.js";
import { isPlatformPermission, type Permission } from "./permission.js";

export interface AuthGuards {
  /** 401 without a valid access token; 403 when the token is for the other audience. */
  requireAuth(audience?: Audience): RequestHandler;
  /**
   * requireAuth plus every listed permission (403 `auth.forbidden` otherwise).
   * The audience follows the codes: platform.* codes need a platform token.
   */
  requirePermission(...permissions: Permission[]): RequestHandler;
  /** Like requirePermission, but any one of the listed codes is enough. */
  requireAnyPermission(...permissions: Permission[]): RequestHandler;
}

/** Actor on a request that passed requireAuth/requirePermission; throws if a route forgot the guard. */
export function getActor(req: Request): Actor {
  if (!req.actor) {
    throw new HttpError(401, MessageKey.AUTH_UNAUTHORIZED);
  }
  return req.actor;
}

/** The actor's organisation; 403 for a platform actor on a tenant-only code path. */
export function getActorOrgId(actor: Actor): string {
  if (!actor.orgId) {
    throw new HttpError(403, MessageKey.AUTH_WRONG_AUDIENCE);
  }
  return actor.orgId;
}

export function createAuthGuards(
  verifier: AccessTokenVerifier,
  resolver: ActorResolver,
): AuthGuards {
  async function authenticate(req: Request): Promise<Actor> {
    if (req.actor) {
      return req.actor;
    }
    const token = extractBearerToken(req);
    if (!token) {
      throw new HttpError(401, MessageKey.AUTH_UNAUTHORIZED);
    }
    let claims: AccessTokenClaims;
    try {
      claims = verifier.verifyAccessToken(token);
    } catch {
      throw new HttpError(401, MessageKey.AUTH_UNAUTHORIZED);
    }
    req.actor = await resolver.resolve(claims);
    return req.actor;
  }

  function assertAudience(actor: Actor, audience: Audience | undefined) {
    if (audience && actor.audience !== audience) {
      throw new HttpError(403, MessageKey.AUTH_WRONG_AUDIENCE);
    }
  }

  function permissionGuard(
    permissions: Permission[],
    mode: "all" | "any",
  ): RequestHandler {
    if (permissions.length === 0) {
      throw new Error("a permission guard needs at least one permission");
    }
    const platform = permissions.map(isPlatformPermission);
    if (platform.some((p) => p !== platform[0])) {
      throw new Error(
        "a permission guard cannot mix platform and tenant codes",
      );
    }
    const audience: Audience = platform[0] ? "platform" : "tenant";
    return async (req: Request, _res: Response, next: NextFunction) => {
      const actor = await authenticate(req);
      assertAudience(actor, audience);
      const held = (code: Permission) => actor.permissions.has(code);
      if (mode === "all" ? !permissions.every(held) : !permissions.some(held)) {
        throw new HttpError(403, MessageKey.AUTH_FORBIDDEN);
      }
      next();
    };
  }

  return {
    requireAuth(audience) {
      return async (req: Request, _res: Response, next: NextFunction) => {
        assertAudience(await authenticate(req), audience);
        next();
      };
    },

    requirePermission(...permissions) {
      return permissionGuard(permissions, "all");
    },

    requireAnyPermission(...permissions) {
      return permissionGuard(permissions, "any");
    },
  };
}
