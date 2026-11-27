/** Warns (does not block) when a vehicle's route roster exceeds its seating capacity. */
export function isOverCapacity(seatingCapacity: number, assignedStudentCount: number): boolean {
  return assignedStudentCount > seatingCapacity;
}
