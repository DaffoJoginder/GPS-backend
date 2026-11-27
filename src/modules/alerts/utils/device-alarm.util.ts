import type { AlertType } from '../../../common/constants/alert.constants.js';

/**
 * ALR-01 — turns a tracker's own alarm code (gps.alarm.v1 `alarmCode`) into an
 * alert type. Codes are protocol-specific: the same number can mean different
 * things on different devices (0x0E is low battery on G17), so the mapping is
 * chosen by the event's `protocol`.
 *
 * Codes that are deliberately NOT mapped:
 * - overspeed (GT06N/G17 0x06, Zhongxun FX 0x02 and 0x86): the engine already raises OVERSPEED from speed, using the
 *   organization's limit and minimum duration. The device's own limit is set on
 *   the device and would raise a second, inconsistent alert.
 * - ACC on/off (G17 0xFE/0xFF): ignition changes, not alerts. Ignition already
 *   reaches the backend on every position.
 */
const GT06N_ALARMS: Readonly<Record<number, AlertType>> = {
  0x01: 'SOS',
  0x02: 'POWER_CUT',
  0x03: 'TAMPER', // vibration
  0x04: 'GEOFENCE_ENTER', // fence configured on the device
  0x05: 'GEOFENCE_EXIT',
  0x0e: 'TAMPER',
};

/** G17 wired / magnet, alarm type byte of the 0x16 packet (vendor spec 31-01-2024, §5.4.1.18). */
const G17_ALARMS: Readonly<Record<number, AlertType>> = {
  0x01: 'SOS',
  0x02: 'POWER_CUT', // external power removed / wire cut
  0x03: 'TAMPER', // vibration
  0x04: 'GEOFENCE_ENTER', // fence configured on the device
  0x05: 'GEOFENCE_EXIT',
  0x09: 'TAMPER', // displacement: moved while parked / armed
  0x0e: 'LOW_BATTERY',
};

/**
 * Zhongxun A50 (spec "A50 network protocol 20220410"). The gateway sends the
 * FX alert bit (0x01–0x10) for alarms inside GPS packets, and the protocol
 * number (0x81–0x99) for standalone alarm packets.
 *
 * Wi-Fi attendance enter/leave (FX 0x04 / 0x08) is not mapped: an attendance
 * point is a Wi-Fi hotspot set up for check-in, not a geofence, and the spec
 * gives no location for it.
 */
const ZHONGXUN_ALARMS: Readonly<Record<number, AlertType>> = {
  0x01: 'TAMPER', // FX: vibration
  0x10: 'LOW_BATTERY', // FX: low power
  0x81: 'LOW_BATTERY', // 0x81 + 0x02: low power, sent every 12 h
  0x94: 'TAMPER', // vibration alarm packet
  0x99: 'SOS', // SOS button
};

const BY_PROTOCOL: Readonly<Record<string, Readonly<Record<number, AlertType>>>> = {
  GT06N: GT06N_ALARMS,
  G17: G17_ALARMS,
  ZHONGXUN: ZHONGXUN_ALARMS,
};

/**
 * Returns the alert type for a device alarm, or null when the code should not
 * raise an alert. Events without a protocol (published before the gateway sent
 * one) use the GT06N table, which is what the engine did before.
 */
export function mapDeviceAlarm(protocol: string | null | undefined, alarmCode: number): AlertType | null {
  const table = BY_PROTOCOL[protocol ?? 'GT06N'];
  if (!table) return null;
  return table[alarmCode] ?? null;
}
