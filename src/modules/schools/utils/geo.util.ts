import { SchoolErrorCodes } from '../../../common/constants/error-codes.js';
import { AppError } from '../../../common/errors/app.error.js';

/** SCH-02 — the school's location doubles as its geofence destination. */
export function assertValidCoordinates(lat: number, lng: number): void {
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    throw AppError.badRequest(
      SchoolErrorCodes.SCHOOL_LOCATION_REQUIRED,
      'Latitude must be between -90 and 90 and longitude between -180 and 180',
    );
  }
}
