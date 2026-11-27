import { describe, expect, it } from 'vitest';
import { isAssignedToFieldTrip } from './field-assignment.util.js';

describe('isAssignedToFieldTrip', () => {
  it('uses trip-level assignment over vehicle default', () => {
    expect(
      isAssignedToFieldTrip('driver-1', { driverId: 'driver-1', attendantId: 'at-1' }, [
        { userId: 'other', assignmentRole: 'PRIMARY' },
      ]),
    ).toBe(true);
    expect(
      isAssignedToFieldTrip('other', { driverId: 'driver-1', attendantId: 'at-1' }, [
        { userId: 'other', assignmentRole: 'PRIMARY' },
      ]),
    ).toBe(false);
  });

  it('falls back to vehicle staff when the trip role is empty', () => {
    expect(
      isAssignedToFieldTrip('driver-1', { driverId: null, attendantId: null }, [
        { userId: 'driver-1', assignmentRole: 'PRIMARY' },
      ]),
    ).toBe(true);
  });
});
