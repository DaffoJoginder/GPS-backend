import { StudentErrorCodes } from '../../../common/constants/error-codes.js';
import { AppError } from '../../../common/errors/app.error.js';

/** The pickup stop must belong to the pickup route; the drop stop to the drop route. */
export function assertStopOnRoute(routeStopIds: string[], stopId: string): void {
  if (!routeStopIds.includes(stopId)) {
    throw AppError.badRequest(StudentErrorCodes.STOP_NOT_ON_ROUTE, 'This stop is not on the chosen route', {
      stopId,
    });
  }
}

/** Both routes must belong to the student's own school. */
export function assertRouteInSchool(routeSchoolId: string, studentSchoolId: string): void {
  if (routeSchoolId !== studentSchoolId) {
    throw AppError.badRequest(
      StudentErrorCodes.ROUTE_NOT_IN_SCHOOL,
      'This route does not belong to the student\'s school',
    );
  }
}
