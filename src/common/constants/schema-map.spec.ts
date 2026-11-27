import { describe, expect, it } from 'vitest';
import { aliasSiteRequest, aliasSiteResponse } from './schema-map.js';

describe('aliasSiteRequest', () => {
  it('copies siteId onto schoolId when schoolId is absent', () => {
    const body: Record<string, unknown> = { siteId: 's1' };
    aliasSiteRequest(body);
    expect(body.schoolId).toBe('s1');
  });

  it('does not overwrite an existing schoolId', () => {
    const body: Record<string, unknown> = { siteId: 's1', schoolId: 's2' };
    aliasSiteRequest(body);
    expect(body.schoolId).toBe('s2');
  });
});

describe('aliasSiteResponse', () => {
  it('adds siteId and passengers next to school/student fields', () => {
    const out = aliasSiteResponse({
      schoolId: 's1',
      schoolIds: ['s1'],
      studentId: 'p1',
      students: 12,
    });
    expect(out).toMatchObject({
      schoolId: 's1',
      siteId: 's1',
      schoolIds: ['s1'],
      siteIds: ['s1'],
      studentId: 'p1',
      passengerId: 'p1',
      students: 12,
      passengers: 12,
    });
  });
});
