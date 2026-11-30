export const AUDIENCES = ["tenant", "platform"] as const;
export type Audience = (typeof AUDIENCES)[number];

/** ORG: every site of the organisation, now and future. SITE: only `siteIds`. */
export type Scope = "ORG" | "SITE";

/** Where one permission applies: the union over every live assignment that grants it. */
export interface Grant {
  scope: Scope;
  /** Empty for ORG scope. */
  siteIds: string[];
}

/**
 * Who is calling, resolved once per request by requireAuth/requirePermission
 * and put on `req.actor`. Permissions and scope are computed from the
 * caller's live role assignments, never from the token.
 */
export interface Actor {
  userId: string;
  audience: Audience;
  /** Null for platform users. */
  orgId: string | null;
  sessionId: string;
  /**
   * Overall reach, for display: ORG if any live assignment is ORG-scoped,
   * otherwise SITE over the union of sites. Authorisation decisions about a
   * site use the per-permission `grants` (see site-scope.ts), so a SITE-scoped
   * admin role plus an ORG-scoped driver role never adds up to an org admin.
   */
  scope: Scope;
  siteIds: string[];
  permissions: ReadonlySet<string>;
  grants: ReadonlyMap<string, Grant>;
  /** Tenant persona (home screen); null for platform users. */
  persona: string | null;
}

/** Claims of an access JWT. `tv` is the user's token_version when it was issued. */
export interface AccessTokenClaims {
  sub: string;
  aud: Audience;
  sid: string;
  tv: number;
  org?: string;
  /** Expiry, seconds since the epoch (the realtime gateway closes the socket then). */
  exp?: number;
}

/** Implemented by the auth module (token service); throws on a bad or expired token. */
export interface AccessTokenVerifier {
  verifyAccessToken(token: string): AccessTokenClaims;
}

/**
 * Implemented by the access module. Turns verified claims into an Actor:
 * checks the session is live, the user active with the same token_version,
 * the organisation active, and loads live permissions. Throws HttpError.
 */
export interface ActorResolver {
  resolve(claims: AccessTokenClaims): Promise<Actor>;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      actor?: Actor;
    }
  }
}
