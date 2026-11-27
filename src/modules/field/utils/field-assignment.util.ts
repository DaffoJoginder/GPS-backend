/** Trip-level driver/attendant wins; otherwise the vehicle default staff. */
export function isAssignedToFieldTrip(
  userId: string,
  trip: { driverId?: string | null; attendantId?: string | null },
  vehicleStaff: { userId: string; assignmentRole: 'PRIMARY' | 'BACKUP' }[] = [],
): boolean {
  if (trip.driverId === userId || trip.attendantId === userId) return true;
  if (!trip.driverId && vehicleStaff.some((row) => row.userId === userId && row.assignmentRole === 'PRIMARY')) {
    return true;
  }
  if (!trip.attendantId && vehicleStaff.some((row) => row.userId === userId && row.assignmentRole === 'BACKUP')) {
    return true;
  }
  return false;
}
