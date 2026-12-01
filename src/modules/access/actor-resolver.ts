import {
  isEntitled,
  isPlatformPermission,
  type AccessTokenClaims,
  type Actor,
  type ActorResolver,
  type EntitlementsProvider,
  type Grant,
} from "../../core/authorization/index.js";
import { HttpError } from "../../core/http/index.js";
import { MessageKey } from "../../i18n/message-keys.js";
import { orgAllowsLogin } from "../auth/index.js";
import type { LiveGrantRow } from "./access.model.js";
import type { AccessRepos } from "./access.repos.js";

/** Folds live assignments into per-permission grants (ORG wins; SITE grants union their sites). */
export function toGrants(rows: LiveGrantRow[]): Map<string, Grant> {
  const grants = new Map<string, Grant>();
  for (const row of rows) {
    for (const code of row.permissions) {
      const current = grants.get(code);
      if (current?.scope === "ORG") continue;
      if (row.scope === "ORG") {
        grants.set(code, { scope: "ORG", siteIds: [] });
      } else {
        const sites = new Set([...(current?.siteIds ?? []), ...row.site_ids]);
        grants.set(code, { scope: "SITE", siteIds: [...sites].sort() });
      }
    }
  }
  return grants;
}

/**
 * Resolves the caller on every authenticated request, straight from the DB
 * (no permission cache yet — correctness first: a deactivation, revoked
 * session or expired role takes effect on the very next request; a
 * per-user cache can be added here later without touching any route).
 */
export class AccessActorResolver implements ActorResolver {
  constructor(
    private readonly repos: AccessRepos,
    private readonly entitlements: EntitlementsProvider,
  ) {}

  async resolve(claims: AccessTokenClaims): Promise<Actor> {
    const unauthorized = () => new HttpError(401, MessageKey.AUTH_UNAUTHORIZED);
    const { auth } = this.repos;
    if (
      !(await auth.sessions.isFamilyLive(claims.sid, claims.sub, claims.aud))
    ) {
      throw unauthorized();
    }

    if (claims.aud === "platform") {
      const user = await auth.platformUsers.findById(claims.sub);
      if (
        !user ||
        user.status !== "ACTIVE" ||
        user.token_version !== claims.tv
      ) {
        throw unauthorized();
      }
      const codes = user.permissions.filter(isPlatformPermission);
      return {
        userId: user.id,
        audience: "platform",
        orgId: null,
        sessionId: claims.sid,
        scope: "ORG",
        siteIds: [],
        permissions: new Set(codes),
        grants: new Map(
          codes.map((code) => [code, { scope: "ORG", siteIds: [] }]),
        ),
        persona: null,
      };
    }

    const orgId = claims.org;
    if (!orgId) throw unauthorized();
    const user = await auth.users.findById(orgId, claims.sub);
    if (!user || user.status !== "ACTIVE" || user.token_version !== claims.tv) {
      throw unauthorized();
    }
    if (!orgAllowsLogin(await auth.orgs.findById(orgId))) {
      throw new HttpError(403, MessageKey.AUTH_ORG_SUSPENDED);
    }
    const rows = await this.repos.userRoles.liveGrants(orgId, user.id);
    const grants = toGrants(rows);
    // Codes from a module the org doesn't run or a feature its plan lacks are
    // dropped here, so no route and no screen sees them (RBAC-08).
    const entitlements = await this.entitlements.forOrg(orgId);
    for (const code of [...grants.keys()]) {
      if (!isEntitled(code, entitlements)) grants.delete(code);
    }
    const orgWide = rows.some((row) => row.scope === "ORG");
    return {
      userId: user.id,
      audience: "tenant",
      orgId,
      sessionId: claims.sid,
      scope: orgWide ? "ORG" : "SITE",
      siteIds: orgWide
        ? []
        : [...new Set(rows.flatMap((row) => row.site_ids))].sort(),
      permissions: new Set(grants.keys()),
      grants,
      persona: user.persona,
    };
  }
}
