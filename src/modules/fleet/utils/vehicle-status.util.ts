export const VEHICLE_STATUSES = ['ACTIVE', 'INACTIVE', 'MAINTENANCE'] as const;
export type VehicleStatus = (typeof VEHICLE_STATUSES)[number];

/** A vehicle in MAINTENANCE is excluded from trip generation (business rule, consumed by module 06). */
export function isAvailableForTripGeneration(status: VehicleStatus): boolean {
  return status === 'ACTIVE';
}
