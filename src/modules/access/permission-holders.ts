import {
  isEntitled,
  type EntitlementsProvider,
  type TenantPermission,
} from "../../core/authorization/index.js";
import type { PermissionHolderRepository } from "./repository/index.js";

/** An active tenant user, with what a notifier needs to reach them. */
export interface Recipient {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  language: string;
}

/**
 * Who holds a permission at a site right now (live assignments, active
 * users, the organisation's entitlements), for notification fan-out: the
 * same rule the actor resolver applies per request — an ORG grant reaches
 * every site; a SITE grant only its sites; a site-less subject (siteId
 * null) only ORG grants. Never crosses the organisation.
 */
export class PermissionHolders {
  constructor(
    private readonly repo: PermissionHolderRepository,
    private readonly entitlements: EntitlementsProvider,
  ) {}

  async at(
    orgId: string,
    permission: TenantPermission,
    siteId: string | null,
  ): Promise<Recipient[]> {
    if (!isEntitled(permission, await this.entitlements.forOrg(orgId))) {
      return [];
    }
    return this.repo.holders(orgId, permission, siteId);
  }
}
