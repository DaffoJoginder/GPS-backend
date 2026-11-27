import { describe, expect, it } from 'vitest';
import { filterPermissionsByPlan } from './plan-feature.util.js';

describe('filterPermissionsByPlan', () => {
  const catalogue = [
    { code: 'route.manage', featureKey: null },
    { code: 'attendance.mark', featureKey: 'ATTENDANCE' },
    { code: 'billing.manage', featureKey: 'BILLING' },
  ];

  it('always keeps permissions with no feature gate', () => {
    const result = filterPermissionsByPlan(catalogue, []);
    expect(result.map((p) => p.code)).toEqual(['route.manage']);
  });

  it('includes a gated permission only when its feature key is on the plan', () => {
    const result = filterPermissionsByPlan(catalogue, ['ATTENDANCE']);
    expect(result.map((p) => p.code)).toEqual(['route.manage', 'attendance.mark']);
  });
});
