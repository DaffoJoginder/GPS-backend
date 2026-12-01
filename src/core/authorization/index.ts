export {
  TENANT_PERMISSION_CATALOGUE,
  TENANT_PERMISSIONS,
  PLATFORM_PERMISSIONS,
  SYSTEM_ROLE_KEYS,
  SYSTEM_ROLE_NAMES,
  SYSTEM_ROLE_PERMISSIONS,
  PERSONAS,
  PERSONA_FOR_SYSTEM_ROLE,
  PLATFORM_ROLES,
  PLATFORM_ROLE_PERMISSIONS,
  isPlatformPermission,
  isTenantPermission,
} from "./permission.js";
export type {
  Permission,
  TenantPermission,
  PlatformPermission,
  PlatformRole,
  SystemRoleKey,
  Persona,
} from "./permission.js";
export {
  INDUSTRIES,
  INDUSTRY_MODULES,
  MODULES_BY_INDUSTRY,
  FEATURE_KEYS,
  PERMISSION_FEATURE_KEYS,
  UNRESTRICTED,
  effectiveModules,
  isEntitled,
  isIndustry,
} from "./entitlements.js";
export type {
  Industry,
  IndustryModule,
  FeatureKey,
  PlanLimits,
  OrgEntitlements,
  EntitlementsProvider,
} from "./entitlements.js";
export { AUDIENCES } from "./actor.js";
export type {
  Actor,
  Audience,
  Scope,
  Grant,
  AccessTokenClaims,
  AccessTokenVerifier,
  ActorResolver,
} from "./actor.js";
export { extractBearerToken } from "./bearer-token.js";
export { createAuthGuards, getActor, getActorOrgId } from "./auth-guards.js";
export type { AuthGuards } from "./auth-guards.js";
export {
  grantFor,
  canAccessSite,
  assertSiteAccess,
  siteFilter,
  canGrant,
} from "./site-scope.js";
