export const MOVEMENT_STATES = ['MOVING', 'IDLE', 'STOPPED', 'OFFLINE'] as const;
export type MovementState = (typeof MOVEMENT_STATES)[number];

const OFFLINE_THRESHOLD_SECONDS = 5 * 60;
const MOVING_SPEED_THRESHOLD_KMPH = 5;

/**
 * TEL-05 — MOVING / IDLE (ignition on, speed<5) / STOPPED (ignition off) / OFFLINE (>5min no data).
 *
 * `ignition: null` means the device does not report ignition (Zhongxun A50, magnet
 * G17, or no heartbeat yet). Then speed alone decides: MOVING at/above the
 * threshold, otherwise STOPPED (IDLE needs a known running engine).
 */
export function classifyMovementState(input: {
  ignition: boolean | null;
  speedKmph: number;
  secondsSinceLastPacket: number;
}): MovementState {
  if (input.secondsSinceLastPacket > OFFLINE_THRESHOLD_SECONDS) return 'OFFLINE';
  const moving = input.speedKmph >= MOVING_SPEED_THRESHOLD_KMPH;
  if (input.ignition === null) return moving ? 'MOVING' : 'STOPPED';
  if (!input.ignition) return 'STOPPED';
  return moving ? 'MOVING' : 'IDLE';
}
