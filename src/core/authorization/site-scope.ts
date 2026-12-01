import { HttpError } from "../http/index.js";
import { MessageKey } from "../../i18n/message-keys.js";
import type { Actor, Grant } from "./actor.js";
import type { Permission } from "./permission.js";

/**
 * The one site-scope check services use: where does the actor hold
 * `permission`? ORG reaches every site of their organisation; SITE only the
 * listed ones. (Whether a site belongs to the organisation at all is the
 * repository's job: tenant repositories always filter by organization_id.)
 */
export function grantFor(actor: Actor, permission: Permission): Grant {
  const grant = actor.grants.get(permission);
  if (!grant) {
    throw new HttpError(403, MessageKey.AUTH_FORBIDDEN);
  }
  return grant;
}

export function canAccessSite(
  actor: Actor,
  permission: Permission,
  siteId: string,
): boolean {
  const grant = actor.grants.get(permission);
  return (
    grant !== undefined &&
    (grant.scope === "ORG" || grant.siteIds.includes(siteId))
  );
}

export function assertSiteAccess(
  actor: Actor,
  permission: Permission,
  siteIds: string | string[],
): void {
  for (const siteId of Array.isArray(siteIds) ? siteIds : [siteIds]) {
    if (!canAccessSite(actor, permission, siteId)) {
      throw new HttpError(403, MessageKey.ACCESS_SCOPE_OUT_OF_BOUNDS);
    }
  }
}

/** For list queries: the site ids to restrict to, or null for "every site in the org". */
export function siteFilter(
  actor: Actor,
  permission: Permission,
): string[] | null {
  const grant = grantFor(actor, permission);
  return grant.scope === "ORG" ? null : grant.siteIds;
}

/**
 * Whether the actor may hand `permission` out at the given scope: an ORG
 * grant needs the actor to hold it org-wide; a SITE grant needs every listed
 * site inside the actor's own reach for it.
 */
export function canGrant(
  actor: Actor,
  permission: string,
  target: Grant,
): boolean {
  const own = actor.grants.get(permission);
  if (!own) return false;
  if (own.scope === "ORG") return true;
  return (
    target.scope === "SITE" &&
    target.siteIds.every((id) => own.siteIds.includes(id))
  );
}
