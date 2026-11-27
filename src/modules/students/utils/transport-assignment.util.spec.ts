import { describe, expect, it } from 'vitest';
import { assertRouteInSchool, assertStopOnRoute } from './transport-assignment.util.js';

describe('assertStopOnRoute', () => {
  it('accepts a stop that belongs to the route', () => {
    expect(() => assertStopOnRoute(['s1', 's2'], 's1')).not.toThrow();
  });

  it('rejects a stop not on the route', () => {
    expect(() => assertStopOnRoute(['s1', 's2'], 's3')).toThrow(/not on the chosen route/i);
  });
});

describe('assertRouteInSchool', () => {
  it('accepts a route belonging to the student\'s school', () => {
    expect(() => assertRouteInSchool('school1', 'school1')).not.toThrow();
  });

  it('rejects a route from a different school', () => {
    expect(() => assertRouteInSchool('school2', 'school1')).toThrow();
  });
});
