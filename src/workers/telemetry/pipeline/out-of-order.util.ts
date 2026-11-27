/** Out-of-order packets older than the live state must not overwrite vehicle_live_status. */
export function isOutOfOrder(currentRecordedAt: Date | null, incomingRecordedAt: Date): boolean {
  if (!currentRecordedAt) return false;
  return incomingRecordedAt.getTime() < currentRecordedAt.getTime();
}
