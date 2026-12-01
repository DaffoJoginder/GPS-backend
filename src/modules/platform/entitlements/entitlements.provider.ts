import {
  effectiveModules,
  type EntitlementsProvider,
  type OrgEntitlements,
} from "../../../core/authorization/index.js";
import type { PlatformRepos } from "../platform.repos.js";

/**
 * Reads an organisation's entitlements on every authenticated tenant request
 * (no cache yet, like the actor resolver): its enabled modules and, from its
 * current subscription, the plan's features and limits. An organisation
 * without a subscription (seeded before Phase 2) is not gated by plan.
 */
export class PlatformEntitlementsProvider implements EntitlementsProvider {
  constructor(private readonly repos: PlatformRepos) {}

  async forOrg(orgId: string): Promise<OrgEntitlements> {
    const org = await this.repos.orgs.findById(orgId);
    const current = await this.repos.subscriptions.current(orgId);
    return {
      modules: org ? effectiveModules(org.industry, org.enabled_modules) : [],
      featureKeys: current ? current.plan_feature_keys : null,
      limits: {
        sites: current?.max_sites ?? null,
        vehicles: current?.max_vehicles ?? null,
        passengers: current?.max_passengers ?? null,
        users: current?.max_users ?? null,
      },
    };
  }
}
