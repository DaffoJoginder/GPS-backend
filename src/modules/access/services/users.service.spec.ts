import { describe, expect, it, vi } from 'vitest';
import { AppError } from '../../../common/errors/app.error.js';
import type { AuthenticatedUser } from '../../../common/types/authenticated-user.js';
import { UsersService } from './users.service.js';

function actor(overrides: Partial<AuthenticatedUser> = {}): AuthenticatedUser {
  return {
    userId: 'u1',
    audience: 'tenant',
    organizationId: 'org1',
    scope: 'ORG',
    schoolIds: [],
    permissions: ['user.manage'],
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

function mockStore() {
  return {
    listUsersInOrg: vi.fn(),
    findRoleAssignmentsForUsers: vi.fn(),
    findUserById: vi.fn(),
  };
}

function makeService() {
  const store = mockStore();
  const abilities = { invalidate: vi.fn(), invalidateAndBump: vi.fn() };
  const messaging = { sendInvite: vi.fn() };
  const redis = { client: { publish: vi.fn() } };
  const service = new UsersService(
    store as never,
    abilities as never,
    messaging as never,
    redis as never,
  );
  return { service, store };
}

describe('UsersService', () => {
  it('refuses list without a tenant org', async () => {
    const { service } = makeService();
    try {
      await service.list({ page: 1, limit: 20 }, actor({ organizationId: undefined }));
      throw new Error('expected throw');
    } catch (error) {
      expectCode(error, 'TENANT_ONLY');
    }
  });

  it('lists users in the actor org', async () => {
    const { service, store } = makeService();
    const row = {
      id: 'u2',
      name: 'Meera',
      email: 'meera@dps.edu',
      phone: null,
      status: 'ACTIVE',
      persona: 'site_admin',
      scope: 'SCHOOL',
      schoolIds: [],
      createdAt: new Date('2026-01-01'),
    };
    store.listUsersInOrg.mockResolvedValue({ rows: [row], total: 1 });
    store.findRoleAssignmentsForUsers.mockResolvedValue(new Map());

    const result = await service.list({ page: 1, limit: 20 }, actor());
    expect(result.meta.total).toBe(1);
    expect(result.data[0]).toMatchObject({ id: 'u2', email: 'meera@dps.edu' });
  });

  it('requires email or phone on invite', async () => {
    const { service } = makeService();
    try {
      await service.create({ name: 'No Contact', roleAssignments: [] }, actor());
      throw new Error('expected throw');
    } catch (error) {
      expectCode(error, 'BAD_REQUEST');
    }
  });

  it('404s detail for a user outside the org', async () => {
    const { service, store } = makeService();
    store.findUserById.mockResolvedValue(null);
    try {
      await service.detail('missing', actor());
      throw new Error('expected throw');
    } catch (error) {
      expectCode(error, 'USER_NOT_FOUND');
    }
  });

  it('refuses deactivating a user who is already inactive', async () => {
    const { service, store } = makeService();
    store.findUserById.mockResolvedValue({
      id: 'u2',
      organizationId: 'org1',
      status: 'INACTIVE',
    });
    try {
      await service.changeStatus('u2', { action: 'DEACTIVATE' }, actor());
      throw new Error('expected throw');
    } catch (error) {
      expectCode(error, 'USER_ALREADY_INACTIVE');
    }
  });
});
