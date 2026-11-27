import { describe, expect, it } from 'vitest';
import { NearStopDeduper } from './near-stop-dedupe.util.js';

describe('NearStopDeduper', () => {
  it('admits once per (trip, stop, guardian)', () => {
    const d = new NearStopDeduper();
    expect(d.admit('trip1', 'stop1', 'guardian1')).toBe(true);
    expect(d.admit('trip1', 'stop1', 'guardian1')).toBe(false);
  });

  it('treats a different guardian, stop, or trip as distinct', () => {
    const d = new NearStopDeduper();
    d.admit('trip1', 'stop1', 'guardian1');
    expect(d.admit('trip1', 'stop1', 'guardian2')).toBe(true);
    expect(d.admit('trip1', 'stop2', 'guardian1')).toBe(true);
    expect(d.admit('trip2', 'stop1', 'guardian1')).toBe(true);
  });
});
