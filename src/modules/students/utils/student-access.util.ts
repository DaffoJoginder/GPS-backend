import { CommonErrorCodes, RbacErrorCodes } from '../../../common/constants/error-codes.js';
import { TenantPermissions } from '../../../common/constants/permissions.js';
import { AppError } from '../../../common/errors/app.error.js';
import type { AuthenticatedUser } from '../../../common/types/authenticated-user.js';
import { assertSchoolAccessible } from '../../access/utils/scope.util.js';

export function hasStudentView(actor: AuthenticatedUser): boolean {
  return actor.permissions.includes(TenantPermissions.STUDENT_VIEW);
}

/** Staff with student.view, or a linked guardian of an ACTIVE student. */
export function assertCanViewStudent(
  actor: AuthenticatedUser,
  student: { schoolId: string; status: 'ACTIVE' | 'LEFT' },
  guardianUserIds: string[],
): void {
  if (hasStudentView(actor)) {
    assertSchoolAccessible(actor, student.schoolId);
    return;
  }
  if (student.status === 'LEFT' || !guardianUserIds.includes(actor.userId)) {
    throw AppError.forbidden(RbacErrorCodes.SCOPE_OUT_OF_BOUNDS, 'You cannot view this student');
  }
}

export function assertCanManageStudent(actor: AuthenticatedUser): void {
  if (!actor.permissions.includes(TenantPermissions.STUDENT_MANAGE)) {
    throw AppError.forbidden(CommonErrorCodes.PERMISSION_DENIED, 'You cannot manage students');
  }
}
