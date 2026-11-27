import { TransportErrorCodes } from '../../../common/constants/error-codes.js';
import { AppError } from '../../../common/errors/app.error.js';

export const STOP_RADIUS_MIN_M = 10;
export const STOP_RADIUS_MAX_M = 2000;

/** TRN-01 — geofence radius must be 10-2000 m. */
export function assertValidGeofenceRadius(radiusMeters: number): void {
  if (radiusMeters < STOP_RADIUS_MIN_M || radiusMeters > STOP_RADIUS_MAX_M) {
    throw AppError.badRequest(
      TransportErrorCodes.STOP_RADIUS_OUT_OF_RANGE,
      `Geofence radius must be between ${STOP_RADIUS_MIN_M} and ${STOP_RADIUS_MAX_M} meters`,
    );
  }
}
