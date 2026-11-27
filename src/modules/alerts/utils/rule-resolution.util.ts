export interface AlertRuleLike {
  schoolId: string | null; // null = org-wide
}

/** Resolution order: school-specific rule → org-wide rule → system default (caller supplies the default). */
export function resolveRule<T extends AlertRuleLike>(
  schoolId: string,
  rules: T[],
): T | undefined {
  return rules.find((r) => r.schoolId === schoolId) ?? rules.find((r) => r.schoolId === null);
}
