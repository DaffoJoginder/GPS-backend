import { describe, expect, it } from 'vitest';
import { assertValidRouteStopOrder } from './route-stops.util.js';

describe('assertValidRouteStopOrder', () => {
  it('rejects fewer than 2 stops', () => {
    expect(() => assertValidRouteStopOrder([{ stopId: 's1', scheduledTime: '07:00' }])).toThrow(
      /at least 2 stops/i,
    );
  });

  it('accepts strictly increasing scheduled times', () => {
    expect(() =>
      assertValidRouteStopOrder([
        { stopId: 's1', scheduledTime: '07:00' },
        { stopId: 's2', scheduledTime: '07:10' },
        { stopId: 's3', scheduledTime: '07:25' },
      ]),
    ).not.toThrow();
  });

  it('rejects a time that does not increase', () => {
    expect(() =>
      assertValidRouteStopOrder([
        { stopId: 's1', scheduledTime: '07:10' },
        { stopId: 's2', scheduledTime: '07:10' },
      ]),
    ).toThrow(/increase/i);

    expect(() =>
      assertValidRouteStopOrder([
        { stopId: 's1', scheduledTime: '07:10' },
        { stopId: 's2', scheduledTime: '07:05' },
      ]),
    ).toThrow(/increase/i);
  });
});
