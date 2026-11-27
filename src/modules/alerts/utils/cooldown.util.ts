import type { AlertType } from '../../../common/constants/alert.constants.js';

/** Cooldown: no new alert of the same type+vehicle within cooldown_seconds — SOS always bypasses it. */
export function isWithinCooldown(
  type: AlertType,
  lastAlertAt: Date | null,
  now: Date,
  cooldownSeconds: number,
): boolean {
  if (type === 'SOS') return false;
  if (!lastAlertAt) return false;
  return (now.getTime() - lastAlertAt.getTime()) / 1000 < cooldownSeconds;
}
