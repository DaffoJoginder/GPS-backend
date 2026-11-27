import { describe, expect, it } from 'vitest';
import {
  assertNoPrivilegeEscalation,
  assertSchoolAccessible,
  assertSchoolsInActorScope,
  assertScopeAssignable,
  assertValidScopeShape,
} from './scope.util.js';
import type { AuthenticatedUser } from '../../../common/types/authenticated-user.js';

function actor(overrides: Partial<AuthenticatedUser> = {}): AuthenticatedUser {
  return {
    userId: 'u1',
    audience: 'tenant',
    organizationId: 'org1',
    scope: 'ORG',
    schoolIds: [],
    permissions: ['route.manage', 'school.manage'],
    sessionId: 's1',
    tokenVersion: 1,
    isPlatform: false,
    ...overrides,
  };
}

describe('assertNoPrivilegeEscalation', () => {
  it('allows granting only permissions the actor holds', () => {
    expect(() => assertNoPrivilegeEscalation(actor(), ['route.manage'])).not.toThrow();
  });

  it('rejects granting a permission the actor does not hold', () => {
    expect(() => assertNoPrivilegeEscalation(actor(), ['route.manage', 'billing.manage'])).toThrow(
      /PRIVILEGE_ESCALATION|permission/i,
    );
  });
});

describe('assertValidScopeShape', () => {
  it('requires at least one school for SCHOOL scope', () => {
    expect(() => assertValidScopeShape('SCHOOL', undefined)).toThrow();
    expect(() => assertValidScopeShape('SCHOOL', [])).toThrow();
    expect(() => assertValidScopeShape('SCHOOL', ['s1'])).not.toThrow();
  });

  it('does not require schools for ORG scope', () => {
    expect(() => assertValidScopeShape('ORG', undefined)).not.toThrow();
  });
});

describe('assertSchoolsInActorScope', () => {
  it('lets an ORG-scoped actor assign any school', () => {
    expect(() => assertSchoolsInActorScope(actor({ scope: 'ORG' }), ['s1', 's2'])).not.toThrow();
  });

  it('restricts a SCHOOL-scoped actor to their own schools', () => {
    const schoolScoped = actor({ scope: 'SCHOOL', schoolIds: ['s1'] });
    expect(() => assertSchoolsInActorScope(schoolScoped, ['s1'])).not.toThrow();
    expect(() => assertSchoolsInActorScope(schoolScoped, ['s1', 's2'])).toThrow(/SCOPE_OUT_OF_BOUNDS|scope/i);
  });
});

describe('assertScopeAssignable', () => {
  it('lets an ORG-scoped actor assign ORG or SCHOOL', () => {
    expect(() => assertScopeAssignable(actor({ scope: 'ORG' }), 'ORG')).not.toThrow();
    expect(() => assertScopeAssignable(actor({ scope: 'ORG' }), 'SCHOOL')).not.toThrow();
  });

  it('blocks a SCHOOL-scoped actor from assigning ORG scope', () => {
    expect(() => assertScopeAssignable(actor({ scope: 'SCHOOL', schoolIds: ['s1'] }), 'ORG')).toThrow(
      /SCOPE_OUT_OF_BOUNDS|organization-wide/i,
    );
  });
});

describe('assertSchoolAccessible', () => {
  it('403s a School A actor on School B', () => {
    expect(() =>
      assertSchoolAccessible(actor({ scope: 'SCHOOL', schoolIds: ['school-a'] }), 'school-b'),
    ).toThrow(/SCOPE_OUT_OF_BOUNDS|access this school/i);
  });
});
