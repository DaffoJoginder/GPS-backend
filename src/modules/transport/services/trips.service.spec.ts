import { describe, expect, it, vi } from 'vitest';
import { AppError } from '../../../common/errors/app.error.js';
import type { AuthenticatedUser } from '../../../common/types/authenticated-user.js';
import { TripsService } from './trips.service.js';

function actor(overrides: Partial<AuthenticatedUser> = {}): AuthenticatedUser {
  return {
    userId: 'u1',
    audience: 'tenant',
    organizationId: 'org1',
    scope: 'ORG',
    schoolIds: [],
    permissions: ['trip.view', 'trip.operate'],
    sessionId: 's1',
    tokenVersion: 1,
    isPlatform: false,
    ...overrides,
  };
}

function expectCode(error: unknown, code: string) {
  expect(error).toBeInstanceOf(AppError);
  expect((error as AppError).getResponse()).toEqual(expect.objectContaining({ code }));
}

function tripRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 't1',
    organizationId: 'org1',
    schoolId: 'school-a',
    routeId: 'r1',
    tripDate: '2026-09-24',
    status: 'SCHEDULED',
    vehicleId: null,
    driverId: null,
    attendantId: null,
    plannedStart: new Date('2026-09-24T02:30:00.000Z'),
    plannedEnd: null,
    startedAt: null,
    endedAt: null,
    warning: null,
    route: { name: 'R1-AM', code: 'R1-AM', direction: 'PICKUP' },
    vehicle: null,
    driver: null,
    stopEvents: [],
    ...overrides,
  };
}

function makeService() {
  const store = {
    listTripsOnDate: vi.fn(),
    findTripById: vi.fn(),
    updateTrip: vi.fn(async (id: string, patch: Record<string, unknown>) => ({ ...tripRow(), id, ...patch })),
    findVehicleInOrg: vi.fn(),
    findDriverInOrg: vi.fn(),
    updateStopEvent: vi.fn(),
    listOpenTrips: vi.fn(),
  };
  const scheduler = { generateForDate: vi.fn().mockResolvedValue({ created: 2 }) };
  const tripNotifications = { onTripStarted: vi.fn().mockResolvedValue(undefined) };
  const service = new TripsService(store as never, scheduler as never, tripNotifications as never);
  return { service, store, scheduler, tripNotifications };
}

describe('TripsService', () => {
  it('lists trips for the requested date', async () => {
    const { service, store } = makeService();
    store.listTripsOnDate.mockResolvedValue({ rows: [tripRow()], total: 1 });
    const result = await service.list({ page: 1, limit: 20, date: '2026-09-24' }, actor());
    expect(result.meta.total).toBe(1);
    expect(result.data[0]).toMatchObject({ id: 't1', schoolId: 'school-a', status: 'SCHEDULED' });
  });

  it('starts a scheduled trip', async () => {
    const { service, store, tripNotifications } = makeService();
    const row = tripRow();
    store.findTripById.mockImplementation(async () => row);
    store.updateTrip.mockImplementation(async (_id: string, patch: Record<string, unknown>) => {
      Object.assign(row, patch);
      return row;
    });
    const result = await service.start('t1', actor());
    expect(store.updateTrip).toHaveBeenCalledWith('t1', expect.objectContaining({ status: 'IN_PROGRESS' }));
    expect(tripNotifications.onTripStarted).toHaveBeenCalled();
    expect(result.status).toBe('IN_PROGRESS');
  });

  it('refuses starting a trip that is already in progress', async () => {
    const { service, store } = makeService();
    store.findTripById.mockResolvedValue(tripRow({ status: 'IN_PROGRESS' }));
    try {
      await service.start('t1', actor());
      throw new Error('expected throw');
    } catch (error) {
      expectCode(error, 'TRIP_ALREADY_STARTED');
    }
  });

  it('refuses ending a trip that is not in progress', async () => {
    const { service, store } = makeService();
    store.findTripById.mockResolvedValue(tripRow({ status: 'SCHEDULED' }));
    try {
      await service.end('t1', actor());
      throw new Error('expected throw');
    } catch (error) {
      expectCode(error, 'TRIP_NOT_IN_PROGRESS');
    }
  });

  it('blocks generate for a site outside the actor scope', async () => {
    const { service } = makeService();
    try {
      await service.generate(
        { date: '2026-09-24', schoolId: 'school-b' },
        actor({ scope: 'SCHOOL', schoolIds: ['school-a'] }),
      );
      throw new Error('expected throw');
    } catch (error) {
      expectCode(error, 'SCOPE_OUT_OF_BOUNDS');
    }
  });
});
