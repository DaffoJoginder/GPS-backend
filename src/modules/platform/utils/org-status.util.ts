import { PlatformErrorCodes } from '../../../common/constants/error-codes.js';
import {
  ORG_STATUS_TRANSITIONS,
  type OrgStatus,
  type OrgStatusAction,
} from '../../../common/constants/platform.constants.js';
import { AppError } from '../../../common/errors/app.error.js';

/** Validates activate/suspend/reactivate/cancel against the org's current status (PLT-03). */
export function assertOrgStatusTransition(current: OrgStatus, action: OrgStatusAction): OrgStatus {
  const rule = ORG_STATUS_TRANSITIONS[action];

  if (!rule.from.includes(current)) {
    throw AppError.conflict(
      PlatformErrorCodes.ORG_STATUS_INVALID_TRANSITION,
      `Cannot ${action.toLowerCase()} an organization that is ${current}`,
      { current, action },
    );
  }

  return rule.to;
}
