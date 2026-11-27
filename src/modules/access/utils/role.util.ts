import { RbacErrorCodes } from '../../../common/constants/error-codes.js';
import { AppError } from '../../../common/errors/app.error.js';

/** System roles (organization_id NULL) are read-only; tenants clone them instead. */
export function assertRoleIsEditable(isSystemRole: boolean): void {
  if (isSystemRole) {
    throw AppError.forbidden(
      RbacErrorCodes.ROLE_SYSTEM_READONLY,
      'System roles are read-only — clone this role to customize it',
    );
  }
}

/** A role cannot be deleted while assigned to any user. */
export function assertRoleNotAssigned(assignedUserCount: number): void {
  if (assignedUserCount > 0) {
    throw AppError.conflict(
      RbacErrorCodes.ROLE_IN_USE,
      'This role is assigned to one or more users',
      { assignedUserCount },
    );
  }
}
