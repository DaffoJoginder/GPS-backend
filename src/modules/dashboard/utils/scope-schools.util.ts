import { RbacErrorCodes } from '../../../common/constants/error-codes.js';
import { AppError } from '../../../common/errors/app.error.js';
import type { AuthenticatedUser } from '../../../common/types/authenticated-user.js';
import { assertSchoolAccessible } from '../../access/utils/scope.util.js';

export function resolveScopedSchoolIds(actor: AuthenticatedUser, schoolId?: string | null): string[] | null {
  if (schoolId) {
    assertSchoolAccessible(actor, schoolId);
    return [schoolId];
  }
  if (actor.scope === 'SCHOOL') return actor.schoolIds;
  return null;
}

export function requireOrg(actor: AuthenticatedUser): string {
  if (!actor.organizationId) {
    throw AppError.forbidden(RbacErrorCodes.TENANT_ONLY, 'Tenant access only');
  }
  return actor.organizationId;
}
