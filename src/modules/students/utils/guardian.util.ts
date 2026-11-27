import { StudentErrorCodes } from '../../../common/constants/error-codes.js';
import { AppError } from '../../../common/errors/app.error.js';

/** Every student using transport needs ≥ 1 guardian with receivesAlerts = true. */
export function assertHasAlertRecipient(guardians: { receivesAlerts: boolean }[]): void {
  if (!guardians.some((g) => g.receivesAlerts)) {
    throw AppError.badRequest(
      StudentErrorCodes.GUARDIAN_MISSING_ALERTS_RECIPIENT,
      'At least one guardian must have alerts enabled',
    );
  }
}
