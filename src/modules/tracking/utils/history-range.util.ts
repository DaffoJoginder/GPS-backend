import { TelemetryErrorCodes } from '../../../common/constants/error-codes.js';
import { AppError } from '../../../common/errors/app.error.js';

const MAX_HISTORY_RANGE_DAYS = 31;

/** `from` must precede `to`, and the window is capped so one query can't scan a whole year. */
export function assertValidHistoryRange(from: Date, to: Date): void {
  if (from.getTime() >= to.getTime()) {
    throw AppError.badRequest(TelemetryErrorCodes.HISTORY_RANGE_INVALID, '`from` must be before `to`');
  }

  const days = (to.getTime() - from.getTime()) / (24 * 60 * 60 * 1000);
  if (days > MAX_HISTORY_RANGE_DAYS) {
    throw AppError.badRequest(
      TelemetryErrorCodes.HISTORY_RANGE_TOO_LARGE,
      `History range cannot exceed ${MAX_HISTORY_RANGE_DAYS} days`,
      { days: Math.round(days) },
    );
  }
}
