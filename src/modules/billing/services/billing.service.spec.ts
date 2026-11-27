import { describe, expect, it, vi } from 'vitest';
import { AppError } from '../../../common/errors/app.error.js';
import type { AuthenticatedUser } from '../../../common/types/authenticated-user.js';
import { BillingService } from './billing.service.js';

function actor(overrides: Partial<AuthenticatedUser> = {}): AuthenticatedUser {
  return {
    userId: 'u1',
    audience: 'tenant',
    organizationId: 'org1',
    scope: 'ORG',
    schoolIds: [],
    permissions: ['billing.view'],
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

function makeService() {
  const store = {
    findOrgById: vi.fn(),
    findCurrentSubscription: vi.fn(),
    countUsage: vi.fn(),
  };
  const service = new BillingService(store as never);
  return { service, store };
}

const org = { id: 'org1', status: 'ACTIVE', statusReason: null, smsCreditsRemaining: 4000 };

describe('BillingService', () => {
  it('404s current when the org has no subscription', async () => {
    const { service, store } = makeService();
    store.findOrgById.mockResolvedValue(org);
    store.findCurrentSubscription.mockResolvedValue(null);
    try {
      await service.current(actor());
      throw new Error('expected throw');
    } catch (error) {
      expectCode(error, 'SUBSCRIPTION_NOT_FOUND');
    }
  });

  it('returns usage against plan limits', async () => {
    const { service, store } = makeService();
    store.findOrgById.mockResolvedValue(org);
    store.findCurrentSubscription.mockResolvedValue({
      id: 'sub1',
      status: 'ACTIVE',
      kind: 'PAID',
      cycle: 'MONTHLY',
      startDate: '2026-01-01',
      endDate: null,
      graceEndsAt: null,
      plan: { id: 'p1', name: 'Growth', limits: { schools: 5, vehicles: 50, students: 3000, users: 40, smsCredits: 5000, retentionDays: 365 }, featureKeys: [] },
    });
    store.countUsage.mockResolvedValue({ schools: 2, vehicles: 3, students: 120, users: 8 });

    const result = await service.usage(actor());
    expect(result.usage.schools).toEqual({ current: 2, limit: 5 });
    expect(result.usage.vehicles).toEqual({ current: 3, limit: 50 });
    expect(result.usage.students).toEqual({ current: 120, limit: 3000 });
    expect(result.usage.users).toEqual({ current: 8, limit: 40 });
  });

  it('refuses a plan whose limits are below current usage', () => {
    const { service } = makeService();
    const plan = { name: 'Starter', limits: { schools: 1, vehicles: 10, students: 50, users: 5 } };
    try {
      service.assertUsageFitsPlan({ schools: 2, vehicles: 3, students: 10, users: 2 }, plan as never);
      throw new Error('expected throw');
    } catch (error) {
      expectCode(error, 'PLAN_LIMIT_BELOW_USAGE');
    }
  });

  it('marks checkout as not implemented', () => {
    const { service } = makeService();
    try {
      service.checkout();
      throw new Error('expected throw');
    } catch (error) {
      expectCode(error, 'NOT_IMPLEMENTED');
    }
  });
});
