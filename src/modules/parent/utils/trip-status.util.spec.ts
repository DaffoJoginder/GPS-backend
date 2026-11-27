import { resolveParentTripPhase } from './trip-status.util.js';

describe('resolveParentTripPhase', () => {
  it('is not_started when no trip is running', () => {
    expect(resolveParentTripPhase({ tripStatus: 'SCHEDULED' })).toBe('not_started');
    expect(resolveParentTripPhase({ tripStatus: null })).toBe('not_started');
  });

  it('is on_the_way while the trip is in progress', () => {
    expect(
      resolveParentTripPhase({
        tripStatus: 'IN_PROGRESS',
        direction: 'PICKUP',
        childStopStatus: 'PENDING',
        lastStopStatus: 'PENDING',
      }),
    ).toBe('on_the_way');
  });

  it('is at_stop when the child stop has arrived', () => {
    expect(
      resolveParentTripPhase({
        tripStatus: 'IN_PROGRESS',
        childStopStatus: 'ARRIVED',
        lastStopStatus: 'PENDING',
      }),
    ).toBe('at_stop');
  });

  it('is reached_school when the last pickup stop has arrived', () => {
    expect(
      resolveParentTripPhase({
        tripStatus: 'IN_PROGRESS',
        direction: 'PICKUP',
        childStopStatus: 'DEPARTED',
        lastStopStatus: 'ARRIVED',
      }),
    ).toBe('reached_school');
  });
});
