import { describe, expect, it } from 'vitest';
import { mapDeviceAlarm } from './device-alarm.util.js';

describe('mapDeviceAlarm', () => {
  it('maps every G17 alarm that should raise an alert', () => {
    expect(mapDeviceAlarm('G17', 0x01)).toBe('SOS');
    expect(mapDeviceAlarm('G17', 0x02)).toBe('POWER_CUT');
    expect(mapDeviceAlarm('G17', 0x03)).toBe('TAMPER');
    expect(mapDeviceAlarm('G17', 0x04)).toBe('GEOFENCE_ENTER');
    expect(mapDeviceAlarm('G17', 0x05)).toBe('GEOFENCE_EXIT');
    expect(mapDeviceAlarm('G17', 0x09)).toBe('TAMPER');
    expect(mapDeviceAlarm('G17', 0x0e)).toBe('LOW_BATTERY');
  });

  it('ignores G17 overspeed, ACC on/off, normal and unknown codes', () => {
    expect(mapDeviceAlarm('G17', 0x06)).toBeNull();
    expect(mapDeviceAlarm('G17', 0xfe)).toBeNull();
    expect(mapDeviceAlarm('G17', 0xff)).toBeNull();
    expect(mapDeviceAlarm('G17', 0x00)).toBeNull();
    expect(mapDeviceAlarm('G17', 0x42)).toBeNull();
  });

  it('maps GT06N alarms, including device geofences (0x0E stays TAMPER there)', () => {
    expect(mapDeviceAlarm('GT06N', 0x01)).toBe('SOS');
    expect(mapDeviceAlarm('GT06N', 0x02)).toBe('POWER_CUT');
    expect(mapDeviceAlarm('GT06N', 0x03)).toBe('TAMPER');
    expect(mapDeviceAlarm('GT06N', 0x04)).toBe('GEOFENCE_ENTER');
    expect(mapDeviceAlarm('GT06N', 0x05)).toBe('GEOFENCE_EXIT');
    expect(mapDeviceAlarm('GT06N', 0x0e)).toBe('TAMPER');
  });

  it('still ignores GT06N overspeed and normal codes', () => {
    expect(mapDeviceAlarm('GT06N', 0x06)).toBeNull();
    expect(mapDeviceAlarm('GT06N', 0x00)).toBeNull();
  });

  it('falls back to GT06N when the event has no protocol', () => {
    expect(mapDeviceAlarm(undefined, 0x0e)).toBe('TAMPER');
    expect(mapDeviceAlarm(null, 0x01)).toBe('SOS');
  });

  it('maps Zhongxun FX bits and standalone alarm packets', () => {
    expect(mapDeviceAlarm('ZHONGXUN', 0x99)).toBe('SOS');
    expect(mapDeviceAlarm('ZHONGXUN', 0x94)).toBe('TAMPER');
    expect(mapDeviceAlarm('ZHONGXUN', 0x01)).toBe('TAMPER');
    expect(mapDeviceAlarm('ZHONGXUN', 0x10)).toBe('LOW_BATTERY');
    expect(mapDeviceAlarm('ZHONGXUN', 0x81)).toBe('LOW_BATTERY');
  });

  it('ignores Zhongxun overspeed and Wi-Fi attendance', () => {
    expect(mapDeviceAlarm('ZHONGXUN', 0x02)).toBeNull();
    expect(mapDeviceAlarm('ZHONGXUN', 0x86)).toBeNull();
    expect(mapDeviceAlarm('ZHONGXUN', 0x04)).toBeNull();
    expect(mapDeviceAlarm('ZHONGXUN', 0x08)).toBeNull();
  });

  it('raises nothing for protocols without an alarm table', () => {
    expect(mapDeviceAlarm('TELTONIKA', 0x01)).toBeNull();
  });
});
