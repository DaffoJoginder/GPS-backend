import { DEFAULT_SEVERITY, type AlertSeverity, type AlertType } from '../../../common/constants/alert.constants.js';

/** SOS is always CRITICAL, regardless of any rule override (business rule). */
export function resolveSeverity(type: AlertType, ruleOverride?: AlertSeverity): AlertSeverity {
  if (type === 'SOS') return 'CRITICAL';
  return ruleOverride ?? DEFAULT_SEVERITY[type];
}
