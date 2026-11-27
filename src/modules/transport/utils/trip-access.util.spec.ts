import { describe, expect, it } from 'vitest';
import { assertCanOperateTrip, assertCanViewTrip } from './trip-access.util.js';
import type { AuthenticatedUser } from '../../../common/types/authenticated-user.js';

function actor(overrides: Partial<AuthenticatedUser> = {}): AuthenticatedUser {
  return {
    userId: 'driver-1',
    audience: 'tenant',
    organizationId: 'org1',
    scope: 'SCHOOL',
    schoolIds: ['s1'],
    permissions: [],
    sessionId: 'sess1',
    tokenVersion: 1,
    isPlatform: false,
    ...overrides,
  };
}

describe('assertCanViewTrip', () => {
  it('allows a general viewer regardless of assignment', () => {
    const viewer = actor({ permissions: ['trip.view'] });
    expect(() => assertCanViewTrip(viewer, { driverId: 'someone-else' })).not.toThrow();
  });

  it('allows the assigned driver holding only trip.view.own', () => {
    const driver = actor({ permissions: ['trip.view.own'] });
    expect(() => assertCanViewTrip(driver, { driverId: 'driver-1' })).not.toThrow();
    expect(() => assertCanViewTrip(driver, { attendantId: 'driver-1' })).not.toThrow();
  });

  it('rejects trip.view.own for a trip the user is not assigned to', () => {
    const driver = actor({ permissions: ['trip.view.own'] });
    expect(() => assertCanViewTrip(driver, { driverId: 'someone-else' })).toThrow();
  });

  it('rejects a user with neither permission', () => {
    expect(() => assertCanViewTrip(actor({ permissions: [] }), { driverId: 'driver-1' })).toThrow();
  });
});

describe('assertCanOperateTrip', () => {
  it('allows a transport manager with trip.view', () => {
    const tm = actor({ permissions: ['trip.operate', 'trip.view'] });
    expect(() => assertCanOperateTrip(tm, { driverId: 'someone-else' })).not.toThrow();
  });

  it('allows the assigned driver', () => {
    const driver = actor({ permissions: ['trip.operate'] });
    expect(() => assertCanOperateTrip(driver, { driverId: 'driver-1' })).not.toThrow();
  });

  it('rejects an unassigned operator', () => {
    const driver = actor({ permissions: ['trip.operate'] });
    expect(() => assertCanOperateTrip(driver, { driverId: 'someone-else' })).toThrow();
  });
});
