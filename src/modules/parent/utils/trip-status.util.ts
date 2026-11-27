export type ParentTripPhase = 'not_started' | 'on_the_way' | 'at_stop' | 'reached_school';

/** PAR-05 — card phase from the active trip and the child's / last stop. */
export function resolveParentTripPhase(input: {
  tripStatus: string | null | undefined;
  direction?: 'PICKUP' | 'DROP' | null;
  childStopStatus?: string | null;
  lastStopStatus?: string | null;
}): ParentTripPhase {
  if (input.tripStatus !== 'IN_PROGRESS') return 'not_started';
  if (input.direction === 'PICKUP' && input.lastStopStatus === 'ARRIVED') return 'reached_school';
  if (input.childStopStatus === 'ARRIVED') return 'at_stop';
  return 'on_the_way';
}
