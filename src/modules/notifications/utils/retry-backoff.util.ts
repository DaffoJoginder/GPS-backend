import { NOTIFICATION_MAX_RETRIES } from '../../../common/constants/notification.constants.js';

/** NOT-03 — 3 attempts, exponential backoff, then FAILED + DLQ. */
export function backoffSeconds(attempt: number): number {
  return 2 ** attempt * 30; // 30s, 60s, 120s
}

export function shouldMoveToDlq(attempt: number): boolean {
  return attempt >= NOTIFICATION_MAX_RETRIES;
}
