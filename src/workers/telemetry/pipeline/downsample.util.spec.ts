import { describe, expect, it } from 'vitest';
import { downsampleByInterval, downsampleDouglasPeucker, type TrackPoint } from './downsample.util.js';

function point(lat: number, lng: number, secondsFromStart: number): TrackPoint {
  return { lat, lng, recordedAt: new Date(2026, 8, 23, 7, 0, secondsFromStart) };
}

describe('downsampleDouglasPeucker', () => {
  it('keeps a straight line down to its two endpoints', () => {
    const points = Array.from({ length: 20 }, (_, i) => point(28 + i * 0.001, 77 + i * 0.001, i));
    const result = downsampleDouglasPeucker(points, 0.0001);
    expect(result).toHaveLength(2);
    expect(result[0]).toBe(points[0]);
    expect(result[result.length - 1]).toBe(points[points.length - 1]);
  });

  it('keeps a corner point that deviates from the straight line', () => {
    const points = [point(28, 77, 0), point(28.01, 77, 10), point(28.02, 77.02, 20)];
    const result = downsampleDouglasPeucker(points, 0.001);
    expect(result).toHaveLength(3); // the corner survives
  });

  it('always keeps at least the endpoints for 2 points', () => {
    const points = [point(28, 77, 0), point(29, 78, 10)];
    expect(downsampleDouglasPeucker(points, 0.00001)).toEqual(points);
  });

  it('shrinks a dense straight-ish track (≈8,000 points) substantially', () => {
    const points = Array.from({ length: 8000 }, (_, i) => point(28 + i * 0.00001, 77 + i * 0.00001, i));
    const result = downsampleDouglasPeucker(points, 0.0005);
    expect(result.length).toBeLessThan(points.length / 10);
  });
});

describe('downsampleByInterval', () => {
  it('keeps one point per N seconds plus the last point', () => {
    const points = Array.from({ length: 30 }, (_, i) => point(28, 77, i));
    const result = downsampleByInterval(points, 10);
    expect(result[0]).toBe(points[0]);
    expect(result[result.length - 1]).toBe(points[points.length - 1]);
    for (let i = 1; i < result.length - 1; i += 1) {
      const gap = (result[i].recordedAt.getTime() - result[i - 1].recordedAt.getTime()) / 1000;
      expect(gap).toBeGreaterThanOrEqual(10);
    }
  });
});
