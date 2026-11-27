import { describe, expect, it } from 'vitest';
import { assertDeviceTransition, assertNotInstalled, assertValidImei, isValidImeiFormat, passesLuhnCheck } from './device.util.js';

describe('device IMEI validation', () => {
  it('accepts a 15-digit IMEI', () => {
    expect(isValidImeiFormat('356938035643809')).toBe(true);
  });

  it.each(['12345', '3569380356438099', 'abcdefabcdefabc'])('rejects %s', (imei) => {
    expect(isValidImeiFormat(imei)).toBe(false);
    expect(() => assertValidImei(imei)).toThrow();
  });

  it('Luhn-validates a known-good IMEI and rejects a tampered one', () => {
    expect(passesLuhnCheck('490154203237518')).toBe(true);
    expect(passesLuhnCheck('490154203237519')).toBe(false);
  });
});

describe('device status transitions', () => {
  it('allows the forward path IN_STOCK -> ALLOCATED -> INSTALLED', () => {
    expect(() => assertDeviceTransition('IN_STOCK', 'ALLOCATED')).not.toThrow();
    expect(() => assertDeviceTransition('ALLOCATED', 'INSTALLED')).not.toThrow();
  });

  it('rejects skipping a state', () => {
    expect(() => assertDeviceTransition('IN_STOCK', 'INSTALLED')).toThrow();
  });

  it('rejects any transition out of RETIRED', () => {
    expect(() => assertDeviceTransition('RETIRED', 'IN_STOCK')).toThrow();
  });

  it('blocks de-allocating an INSTALLED device', () => {
    expect(() => assertNotInstalled('INSTALLED')).toThrow(/uninstall/i);
    expect(() => assertNotInstalled('ALLOCATED')).not.toThrow();
  });
});
