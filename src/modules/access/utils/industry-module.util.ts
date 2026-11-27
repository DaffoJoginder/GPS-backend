import { PERMISSION_CATALOGUE } from '../../../common/constants/permission-catalogue.js';

/** Drop permissions that belong to an industry module the org has turned off. */
export function filterPermissionsByIndustry<T extends { code: string }>(
  permissions: T[],
  enabledModules: readonly string[],
): T[] {
  const enabled = new Set(enabledModules);
  const requiredByCode = new Map(
    PERMISSION_CATALOGUE.map((entry) => [entry.code, entry.industryModule]),
  );
  return permissions.filter((permission) => {
    const module = requiredByCode.get(permission.code);
    return !module || enabled.has(module);
  });
}
