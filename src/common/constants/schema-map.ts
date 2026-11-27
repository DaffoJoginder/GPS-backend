/**
 * Single layer that maps TypeScript school/student names onto physical
 * sites/passengers columns. Services and DTOs keep schoolId / studentId;
 * only this file and the SiteAliasInterceptor speak siteId / passengerId.
 */
export const SchemaMap = {
  tables: {
    sites: 'sites',
    passengers: 'passengers',
    userRoleSites: 'user_role_sites',
    siteHolidays: 'site_holidays',
    passengerGuardians: 'passenger_guardians',
    passengerTransport: 'passenger_transport',
    schoolStudentProfiles: 'school_student_profiles',
  },
  columns: {
    siteId: 'site_id',
    siteIds: 'site_ids',
    passengerId: 'passenger_id',
    externalId: 'external_id',
    passengersCount: 'passengers',
  },
} as const;

export function aliasSiteRequest(target: Record<string, unknown>) {
  if (target.siteId != null && target.schoolId == null) target.schoolId = target.siteId;
  if (target.siteIds != null && target.schoolIds == null) target.schoolIds = target.siteIds;
  if (target.passengerId != null && target.studentId == null) target.studentId = target.passengerId;
}

export function aliasSiteResponse<T>(value: T): T {
  if (value == null || typeof value !== 'object') return value;
  if (value instanceof Date) return value;
  if (Array.isArray(value)) return value.map((item) => aliasSiteResponse(item)) as T;

  const out: Record<string, unknown> = {};
  for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
    out[key] = aliasSiteResponse(nested);
  }
  if ('schoolId' in out && out.siteId == null) out.siteId = out.schoolId;
  if ('schoolIds' in out && out.siteIds == null) out.siteIds = out.schoolIds;
  if ('studentId' in out && out.passengerId == null) out.passengerId = out.studentId;
  if (typeof out.students === 'number' && out.passengers == null) out.passengers = out.students;
  return out as T;
}
