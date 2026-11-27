import { describe, expect, it } from 'vitest';
import { resolveEffectiveSettings } from './settings.util.js';

describe('resolveEffectiveSettings', () => {
  const orgDefaults = { overspeedLimitKmh: 60, notificationDefaults: { smsEnabled: true, emailEnabled: false } };

  it('falls back to org defaults when the school has no overrides', () => {
    expect(resolveEffectiveSettings(orgDefaults, null)).toEqual(orgDefaults);
  });

  it('lets a school override just the overspeed limit', () => {
    const result = resolveEffectiveSettings(orgDefaults, { overspeedLimitKmh: 50 });
    expect(result.overspeedLimitKmh).toBe(50);
    expect(result.notificationDefaults).toEqual(orgDefaults.notificationDefaults);
  });

  it('merges notification overrides field by field', () => {
    const result = resolveEffectiveSettings(orgDefaults, { notificationDefaults: { emailEnabled: true } });
    expect(result.notificationDefaults).toEqual({ smsEnabled: true, emailEnabled: true });
  });
});
