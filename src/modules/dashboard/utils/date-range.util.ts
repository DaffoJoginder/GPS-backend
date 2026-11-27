import { ReportErrorCodes } from '../../../common/constants/error-codes.js';
import { AppError } from '../../../common/errors/app.error.js';
import { addCalendarDays, wallTimeToDate } from '../../transport/utils/clock.util.js';

export const REPORT_MAX_DAYS = 92;
export const ON_TIME_DELAY_SECONDS = 5 * 60;
export const OFFLINE_AFTER_MS = 30 * 60 * 1000;
export const DASHBOARD_CACHE_TTL_SECONDS = 60;

export function assertReportRange(from: string, to: string): void {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
    throw AppError.badRequest(ReportErrorCodes.REPORT_RANGE_INVALID, 'Use yyyy-mm-dd dates');
  }
  if (to < from) {
    throw AppError.badRequest(ReportErrorCodes.REPORT_RANGE_INVALID, 'End date must be on or after the start date');
  }
  const days =
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000 + 1;
  if (days > REPORT_MAX_DAYS) {
    throw AppError.badRequest(
      ReportErrorCodes.REPORT_RANGE_TOO_LARGE,
      `Date range cannot exceed ${REPORT_MAX_DAYS} days on MVP`,
    );
  }
}

export function rangeBounds(from: string, to: string, timeZone: string) {
  return {
    start: wallTimeToDate(from, '00:00', timeZone),
    end: wallTimeToDate(addCalendarDays(to, 1), '00:00', timeZone),
  };
}

export function isOnTime(delaySeconds: number | null | undefined): boolean {
  if (delaySeconds == null) return false;
  return delaySeconds <= ON_TIME_DELAY_SECONDS;
}
