import { describe, expect, it } from 'vitest';
import { INITIAL_OVERSPEED_STATE, trackOverspeed } from './overspeed.util.js';

describe('trackOverspeed', () => {
  it('triggers once after sustaining 55 km/h in a 40 km/h zone for 20s (acceptance criterion)', () => {
    const limit = 40;
    const t0 = new Date('2026-09-23T07:00:00Z');
    let state = INITIAL_OVERSPEED_STATE;
    let triggeredCount = 0;

    for (let s = 0; s <= 20; s += 1) {
      const now = new Date(t0.getTime() + s * 1000);
      const result = trackOverspeed(state, 55, limit, now);
      state = result.state;
      if (result.shouldTrigger) triggeredCount += 1;
    }

    expect(triggeredCount).toBe(1);
    expect(state.peakSpeedKmph).toBe(55);
  });

  it('does not trigger before the minimum duration', () => {
    const t0 = new Date('2026-09-23T07:00:00Z');
    let state = INITIAL_OVERSPEED_STATE;
    const r1 = trackOverspeed(state, 55, 40, new Date(t0.getTime() + 5000));
    expect(r1.shouldTrigger).toBe(false);
  });

  it('resets once the vehicle drops back under the limit, allowing a future re-trigger', () => {
    const t0 = new Date('2026-09-23T07:00:00Z');
    let state = INITIAL_OVERSPEED_STATE;
    for (let s = 0; s <= 20; s += 1) {
      state = trackOverspeed(state, 55, 40, new Date(t0.getTime() + s * 1000)).state;
    }
    const under = trackOverspeed(state, 30, 40, new Date(t0.getTime() + 21_000));
    expect(under.state).toEqual(INITIAL_OVERSPEED_STATE);
  });

  it('tracks peak speed across a run, not just the latest reading', () => {
    const t0 = new Date('2026-09-23T07:00:00Z');
    let state = INITIAL_OVERSPEED_STATE;
    state = trackOverspeed(state, 45, 40, new Date(t0.getTime())).state;
    state = trackOverspeed(state, 60, 40, new Date(t0.getTime() + 5000)).state;
    state = trackOverspeed(state, 50, 40, new Date(t0.getTime() + 10000)).state;
    expect(state.peakSpeedKmph).toBe(60);
  });
});
