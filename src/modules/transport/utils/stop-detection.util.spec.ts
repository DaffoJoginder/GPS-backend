import { describe, expect, it } from 'vitest';
import { applyPositionToStops, type TrackedStop } from './stop-detection.util.js';

function stop(partial: Partial<TrackedStop> & Pick<TrackedStop, 'stopId' | 'sequence'>): TrackedStop {
  return {
    latitude: 28.6139,
    longitude: 77.209,
    radiusMeters: 100,
    status: 'PENDING',
    dwellStartedAt: null,
    arrivedAt: null,
    departedAt: null,
    delaySeconds: null,
    scheduledAt: new Date('2026-09-23T07:00:00+05:30'),
    ...partial,
  };
}

describe('applyPositionToStops', () => {
  it('marks ARRIVED after dwelling 20s inside a 100 m radius under 5 km/h', () => {
    const stops = [stop({ stopId: 'a', sequence: 1 })];
    const t0 = new Date('2026-09-23T07:00:00+05:30');
    const afterEnter = applyPositionToStops(stops, {
      latitude: 28.6139,
      longitude: 77.209,
      speedKmph: 2,
      at: t0,
    });
    expect(afterEnter[0].status).toBe('PENDING');
    expect(afterEnter[0].dwellStartedAt).toEqual(t0);

    const afterDwell = applyPositionToStops(afterEnter, {
      latitude: 28.61391,
      longitude: 77.209,
      speedKmph: 1,
      at: new Date(t0.getTime() + 20_000),
    });
    expect(afterDwell[0].status).toBe('ARRIVED');
    expect(afterDwell[0].arrivedAt).toBeTruthy();
  });

  it('marks a stop SKIPPED when the vehicle passes at 30 km/h and reaches the next stop', () => {
    const first = stop({ stopId: 'a', sequence: 1, latitude: 28.6139, longitude: 77.209 });
    const second = stop({
      stopId: 'b',
      sequence: 2,
      latitude: 28.62,
      longitude: 77.22,
      scheduledAt: new Date('2026-09-23T07:12:00+05:30'),
    });
    const passing = applyPositionToStops([first, second], {
      latitude: 28.6139,
      longitude: 77.209,
      speedKmph: 30,
      at: new Date('2026-09-23T07:01:00+05:30'),
    });
    expect(passing[0].status).toBe('PENDING');

    const atNext = applyPositionToStops(passing, {
      latitude: 28.62,
      longitude: 77.22,
      speedKmph: 30,
      at: new Date('2026-09-23T07:08:00+05:30'),
    });
    expect(atNext[0].status).toBe('SKIPPED');
  });
});
