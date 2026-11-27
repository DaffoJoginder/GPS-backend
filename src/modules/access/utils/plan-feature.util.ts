/**
 * RBAC-08 — permissions whose feature_key is not in the tenant's plan are
 * hidden from the catalogue and ignored at runtime (never 403 — just absent).
 */
export function filterPermissionsByPlan<T extends { featureKey: string | null }>(
  permissions: T[],
  planFeatureKeys: string[],
): T[] {
  const enabled = new Set(planFeatureKeys);
  return permissions.filter((p) => p.featureKey === null || enabled.has(p.featureKey));
}
