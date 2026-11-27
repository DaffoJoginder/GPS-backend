import { TransportErrorCodes } from '../../../common/constants/error-codes.js';
import { AppError } from '../../../common/errors/app.error.js';

export interface OrderedRouteStop {
  stopId: string;
  scheduledTime: string; // "HH:mm"
}

/**
 * PUT /routes/:id/stops (TRN-03). A route needs ≥ 2 stops; sequence is derived
 * from array order (contiguous 1..n by construction) and scheduled times must
 * strictly increase along that order.
 */
export function assertValidRouteStopOrder(stops: OrderedRouteStop[]): void {
  if (stops.length < 2) {
    throw AppError.badRequest(TransportErrorCodes.ROUTE_NEEDS_TWO_STOPS, 'A route needs at least 2 stops');
  }

  for (let i = 1; i < stops.length; i += 1) {
    if (toMinutes(stops[i].scheduledTime) <= toMinutes(stops[i - 1].scheduledTime)) {
      throw AppError.badRequest(
        TransportErrorCodes.ROUTE_STOP_TIMES_NOT_INCREASING,
        'Scheduled times must increase along the route',
        { atIndex: i, stopId: stops[i].stopId },
      );
    }
  }
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}
