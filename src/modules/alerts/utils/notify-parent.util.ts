import { NEVER_NOTIFY_PARENTS, type AlertType } from '../../../common/constants/alert.constants.js';

/** Parents receive only alerts marked notify_parents — and never device/tamper alerts, ever. */
export function canNotifyParents(type: AlertType, ruleNotifyParents: boolean): boolean {
  if (NEVER_NOTIFY_PARENTS.has(type)) return false;
  return ruleNotifyParents;
}
