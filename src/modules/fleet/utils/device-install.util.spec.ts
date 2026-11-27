import { describe, expect, it } from 'vitest';
import { assertDeviceInstallable, assertDeviceInstalledOnVehicle } from './device-install.util.js';

describe('assertDeviceInstallable', () => {
  it('allows installing an ALLOCATED device', () => {
    expect(() => assertDeviceInstallable('ALLOCATED')).not.toThrow();
  });

  it('rejects a device already INSTALLED elsewhere', () => {
    expect(() => assertDeviceInstallable('INSTALLED')).toThrow(/already installed/i);
  });

  it('rejects a device not allocated to this org', () => {
    expect(() => assertDeviceInstallable('IN_STOCK')).toThrow(/not allocated/i);
  });
});

describe('assertDeviceInstalledOnVehicle', () => {
  it('allows removal when the device is on this vehicle', () => {
    expect(() => assertDeviceInstalledOnVehicle('v1', 'v1')).not.toThrow();
  });

  it('rejects removal when the device is on a different vehicle (or none)', () => {
    expect(() => assertDeviceInstalledOnVehicle('v2', 'v1')).toThrow();
    expect(() => assertDeviceInstalledOnVehicle(null, 'v1')).toThrow();
  });
});
