import { canAccessSite, type Actor } from "../../core/authorization/index.js";
import type { TenantPermission } from "../../core/authorization/index.js";

/** Whether the actor holds `permission` where the subject lives (site-less needs org-wide). */
export function reaches(
  actor: Actor,
  permission: TenantPermission,
  siteId: string | null,
): boolean {
  if (siteId) return canAccessSite(actor, permission, siteId);
  return actor.grants.get(permission)?.scope === "ORG";
}
