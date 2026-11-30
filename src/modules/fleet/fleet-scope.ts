import {
  assertSiteAccess,
  grantFor,
  type Actor,
  type TenantPermission,
} from "../../core/authorization/index.js";
import { HttpError } from "../../core/http/index.js";
import { MessageKey } from "../../i18n/message-keys.js";

/**
 * Site scope for fleet records, which may have no site: a record at a site
 * needs the permission there (core's assertSiteAccess); a record without a
 * site belongs to the whole organisation, so it needs the permission
 * org-wide. 403 access.scopeOutOfBounds otherwise.
 */
export function assertReach(
  actor: Actor,
  permission: TenantPermission,
  siteId: string | null,
): void {
  if (siteId !== null) {
    assertSiteAccess(actor, permission, siteId);
    return;
  }
  if (grantFor(actor, permission).scope !== "ORG") {
    throw new HttpError(403, MessageKey.ACCESS_SCOPE_OUT_OF_BOUNDS);
  }
}

/**
 * The site a new record goes to: a SITE-scoped actor must name one of their
 * sites (400 fleet.siteRequired when they name none).
 */
export function assertTargetSite(
  actor: Actor,
  permission: TenantPermission,
  siteId: string | null,
): void {
  if (siteId === null && grantFor(actor, permission).scope !== "ORG") {
    throw new HttpError(400, MessageKey.FLEET_SITE_REQUIRED);
  }
  assertReach(actor, permission, siteId);
}
