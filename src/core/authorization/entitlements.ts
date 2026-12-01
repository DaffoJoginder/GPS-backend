// What an organisation is entitled to: the industry modules it runs and the
// plan features its subscription includes. A tenant permission outside them
// is simply absent from the actor (never a 403 of its own), so the UI hides
// what the org didn't buy. Platform admin (modules/platform) owns the data;
// the access module only reads it through EntitlementsProvider.
import { TENANT_PERMISSION_CATALOGUE } from "./permission.js";

export const INDUSTRIES = ["SCHOOL", "SHUTTLE", "FLEET"] as const;
export type Industry = (typeof INDUSTRIES)[number];

/** Modules an organisation can have switched on (organizations.enabled_modules). */
export const INDUSTRY_MODULES = [
  "sites",
  "fleet",
  "transport",
  "tracking",
  "alerts",
  "passengers",
] as const;
export type IndustryModule = (typeof INDUSTRY_MODULES)[number];

const CORE_MODULES: IndustryModule[] = [
  "sites",
  "fleet",
  "transport",
  "tracking",
  "alerts",
];

export const MODULES_BY_INDUSTRY: Record<Industry, IndustryModule[]> = {
  SCHOOL: [...CORE_MODULES, "passengers"],
  SHUTTLE: [...CORE_MODULES, "passengers"],
  FLEET: [...CORE_MODULES],
};

/** Plan features that gate permissions (permissions.feature_key). */
export const FEATURE_KEYS = ["LIVE_TRACKING", "ATTENDANCE", "ALERTS"] as const;
export type FeatureKey = (typeof FEATURE_KEYS)[number];

/**
 * Feature gate of each gated tenant permission (mirrors migration 014's
 * feature_key column; test/core/authorization checks they still match).
 */
export const PERMISSION_FEATURE_KEYS: Readonly<Record<string, FeatureKey>> = {
  "attendance.mark": "ATTENDANCE",
  "tracking.live": "LIVE_TRACKING",
  "tracking.live.own": "LIVE_TRACKING",
  "tracking.history": "LIVE_TRACKING",
  "alert.view": "ALERTS",
  "alert.acknowledge": "ALERTS",
  "alert.raise_sos": "ALERTS",
  "alert_rule.manage": "ALERTS",
};

const MODULE_OF = new Map<string, string>(
  TENANT_PERMISSION_CATALOGUE.flatMap((group) =>
    group.permissions.map((code) => [code, group.module] as [string, string]),
  ),
);

export function isIndustry(value: string): value is Industry {
  return (INDUSTRIES as readonly string[]).includes(value);
}

/**
 * The modules an organisation runs: its own list, or its industry's default
 * when the list is empty (organisations created before Phase 2).
 */
export function effectiveModules(
  industry: string,
  enabled: readonly string[],
): string[] {
  if (enabled.length > 0) return [...enabled];
  return [...MODULES_BY_INDUSTRY[isIndustry(industry) ? industry : "SCHOOL"]];
}

/** Plan limits; null means unlimited. */
export interface PlanLimits {
  sites: number | null;
  vehicles: number | null;
  passengers: number | null;
  users: number | null;
}

export interface OrgEntitlements {
  modules: string[];
  /** Null when the organisation has no current subscription: nothing is gated by plan. */
  featureKeys: string[] | null;
  limits: PlanLimits;
}

/** Implemented by the platform module; the access module asks it per request. */
export interface EntitlementsProvider {
  forOrg(orgId: string): Promise<OrgEntitlements>;
}

/** Whether `code` survives the organisation's modules and plan features. */
export function isEntitled(code: string, entitlements: OrgEntitlements) {
  const module = MODULE_OF.get(code);
  if (
    module &&
    (INDUSTRY_MODULES as readonly string[]).includes(module) &&
    !entitlements.modules.includes(module)
  ) {
    return false;
  }
  const feature = PERMISSION_FEATURE_KEYS[code];
  return (
    !feature ||
    entitlements.featureKeys === null ||
    entitlements.featureKeys.includes(feature)
  );
}

/** Everything allowed: for organisations whose entitlements aren't wired (tests, scripts). */
export const UNRESTRICTED: EntitlementsProvider = {
  async forOrg() {
    return {
      modules: [...INDUSTRY_MODULES],
      featureKeys: null,
      limits: { sites: null, vehicles: null, passengers: null, users: null },
    };
  },
};
