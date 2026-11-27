export { Deduper } from './dedupe.util.js';
export { checkNoise } from './noise-filter.util.js';
export { classifyMovementState } from './movement-state.util.js';
export { isOutOfOrder } from './out-of-order.util.js';
export { downsampleByInterval, downsampleDouglasPeucker } from './downsample.util.js';

export interface GpsPositionV1 {
  v: 1;
  imei: string;
  protocol?: string;
  deviceTime: string;
  serverTime?: string;
  lat: number;
  lng: number;
  speedKmph?: number | null;
  heading?: number | null;
  altitudeM?: number | null;
  satellites?: number | null;
  gpsValid?: boolean;
  ignition?: boolean | null;
  batteryVoltage?: number | null;
  gsmSignal?: number | null;
  isHistorical?: boolean;
  raw?: unknown;
}

export function parseGpsPosition(raw: unknown): GpsPositionV1 | null {
  if (!raw || typeof raw !== 'object') return null;
  const e = raw as Record<string, unknown>;
  if (typeof e.imei !== 'string' || typeof e.lat !== 'number' || typeof e.lng !== 'number') return null;
  if (typeof e.deviceTime !== 'string') return null;
  return e as unknown as GpsPositionV1;
}
