import { describe, expect, it } from 'vitest';
import { canNotifyParents } from './notify-parent.util.js';

describe('canNotifyParents', () => {
  it('never notifies parents for device/tamper alerts, even if the rule says to', () => {
    expect(canNotifyParents('DEVICE_OFFLINE', true)).toBe(false);
    expect(canNotifyParents('TAMPER', true)).toBe(false);
    expect(canNotifyParents('POWER_CUT', true)).toBe(false);
    expect(canNotifyParents('LOW_BATTERY', true)).toBe(false);
  });

  it('follows the rule flag for other alert types', () => {
    expect(canNotifyParents('ROUTE_DEVIATION', true)).toBe(true);
    expect(canNotifyParents('ROUTE_DEVIATION', false)).toBe(false);
  });
});
