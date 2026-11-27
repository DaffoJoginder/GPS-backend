import { describe, expect, it } from 'vitest';
import { assertCanJoinRoom, parseRoom } from './room.util.js';
import type { AuthenticatedUser } from '../common/types/authenticated-user.js';

function actor(overrides: Partial<AuthenticatedUser> = {}): AuthenticatedUser {
  return {
    userId: 'u1',
    audience: 'tenant',
    organizationId: 'org1',
    scope: 'ORG',
    schoolIds: [],
    permissions: [],
    sessionId: 's1',
    tokenVersion: 1,
    isPlatform: false,
    ...overrides,
  };
}

describe('parseRoom', () => {
  it('splits kind:id', () => {
    expect(parseRoom('org:org1')).toEqual({ kind: 'org', id: 'org1' });
  });

  it('rejects a malformed room name', () => {
    expect(() => parseRoom('bogus')).toThrow();
    expect(() => parseRoom('planet:earth')).toThrow();
  });
});

describe('assertCanJoinRoom', () => {
  it('lets an ORG-scope user with tracking.live join their org room', () => {
    const u = actor({ scope: 'ORG', permissions: ['tracking.live'] });
    expect(() => assertCanJoinRoom(u, 'org:org1')).not.toThrow();
  });

  it('refuses a SCHOOL-scoped user joining the org room', () => {
    const u = actor({ scope: 'SCHOOL', schoolIds: ['s1'], permissions: ['tracking.live'] });
    expect(() => assertCanJoinRoom(u, 'org:org1')).toThrow();
  });

  it('lets a SCHOOL-scoped user join only their own school room', () => {
    const u = actor({ scope: 'SCHOOL', schoolIds: ['s1'], permissions: ['tracking.live'] });
    expect(() => assertCanJoinRoom(u, 'school:s1')).not.toThrow();
    expect(() => assertCanJoinRoom(u, 'school:s2')).toThrow();
  });

  it('lets a driver with only tracking.live.own join their vehicle room', () => {
    const driver = actor({ permissions: ['tracking.live.own'] });
    expect(() => assertCanJoinRoom(driver, 'vehicle:v1')).not.toThrow();
  });

  it('refuses a parent joining a route room for a child that is not theirs (acceptance criterion)', () => {
    const parent = actor({ permissions: [] });
    expect(() => assertCanJoinRoom(parent, 'route:r1', { isGuardianOfStudentOnRoute: false })).toThrow();
  });

  it('lets a parent join the route room only while ctx confirms guardianship + active trip', () => {
    const parent = actor({ permissions: [] });
    expect(() => assertCanJoinRoom(parent, 'route:r1', { isGuardianOfStudentOnRoute: true })).not.toThrow();
  });

  it('refuses joining without tracking.live or tracking.live.own at all', () => {
    const bystander = actor({ permissions: [] });
    expect(() => assertCanJoinRoom(bystander, 'vehicle:v1')).toThrow();
  });
});
