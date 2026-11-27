import { RbacErrorCodes } from '../../../common/constants/error-codes.js';
import { AppError } from '../../../common/errors/app.error.js';

/** The last active Org Admin cannot be deactivated or lose the role. */
export function assertNotLastOrgAdmin(remainingActiveOrgAdmins: number): void {
  if (remainingActiveOrgAdmins < 1) {
    throw AppError.conflict(
      RbacErrorCodes.LAST_ORG_ADMIN,
      'The organization must keep at least one active Org Admin',
    );
  }
}
