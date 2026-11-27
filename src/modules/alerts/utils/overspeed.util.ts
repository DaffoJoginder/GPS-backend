export interface OverspeedState {
  /** When the vehicle first crossed the limit in the current continuous run, or null if under the limit. */
  since: Date | null;
  peakSpeedKmph: number;
  triggered: boolean;
}

export const INITIAL_OVERSPEED_STATE: OverspeedState = { since: null, peakSpeedKmph: 0, triggered: false };

/**
 * ALR-01 — speed > limit for ≥ 15s triggers exactly once per continuous run
 * (re-arms once the vehicle drops back under the limit). Peak speed and
 * duration are what OVERSPEED stores in `data` (business rule).
 */
export function trackOverspeed(
  state: OverspeedState,
  speedKmph: number,
  limitKmph: number,
  now: Date,
  minDurationSeconds = 15,
): { state: OverspeedState; shouldTrigger: boolean; durationSeconds: number } {
  if (speedKmph <= limitKmph) {
    return { state: INITIAL_OVERSPEED_STATE, shouldTrigger: false, durationSeconds: 0 };
  }

  const since = state.since ?? now;
  const peakSpeedKmph = Math.max(state.peakSpeedKmph, speedKmph);
  const durationSeconds = (now.getTime() - since.getTime()) / 1000;

  const shouldTrigger = !state.triggered && durationSeconds >= minDurationSeconds;

  return {
    state: { since, peakSpeedKmph, triggered: state.triggered || shouldTrigger },
    shouldTrigger,
    durationSeconds,
  };
}
