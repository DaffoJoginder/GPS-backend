import { haversineDistanceMeters } from '../../../modules/transport/utils/geo.util.js';

export interface RawPosition {
  lat: number;
  lng: number;
  recordedAt: Date;
  satellites: number;
  gpsValid: boolean;
}

export interface NoiseCheckResult {
  isNoise: boolean;
  reason?: 'JUMP' | 'LOW_SATELLITES' | 'INVALID_FIX';
}

const MAX_PLAUSIBLE_SPEED_KMPH = 150;
const MIN_SATELLITES = 4;

/** TEL-02 — filters GPS jumps > 150 km/h, < 4 satellites, and invalid fixes. */
export function checkNoise(prev: RawPosition | null, curr: RawPosition): NoiseCheckResult {
  if (!curr.gpsValid) return { isNoise: true, reason: 'INVALID_FIX' };
  if (curr.satellites < MIN_SATELLITES) return { isNoise: true, reason: 'LOW_SATELLITES' };

  if (prev) {
    const seconds = (curr.recordedAt.getTime() - prev.recordedAt.getTime()) / 1000;
    if (seconds > 0) {
      const meters = haversineDistanceMeters(prev.lat, prev.lng, curr.lat, curr.lng);
      const impliedKmph = (meters / seconds) * 3.6;
      if (impliedKmph > MAX_PLAUSIBLE_SPEED_KMPH) return { isNoise: true, reason: 'JUMP' };
    }
  }

  return { isNoise: false };
}
