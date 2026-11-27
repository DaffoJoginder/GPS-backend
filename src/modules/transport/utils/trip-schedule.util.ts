/**
 * The daily 00:30 trip-generation job (TRN-05). Pure predicate so the worker and
 * any admin "preview" endpoint share one rule: idempotency itself is enforced by
 * the DB's UNIQUE(route_id, trip_date), not here.
 */
export interface TripGenerationInput {
  routeActive: boolean;
  daysOfWeek: number[]; // route's active days, 0=Sun..6=Sat
  date: Date;
  isHoliday: boolean;
  vehicleInMaintenance: boolean;
}

export function shouldGenerateTrip(input: TripGenerationInput): boolean {
  if (!input.routeActive) return false;
  if (input.isHoliday) return false;
  if (input.vehicleInMaintenance) return false;
  return input.daysOfWeek.includes(input.date.getDay());
}
