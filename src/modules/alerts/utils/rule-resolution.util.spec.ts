import { describe, expect, it } from 'vitest';
import { resolveRule } from './rule-resolution.util.js';

describe('resolveRule', () => {
  it('prefers a school-specific rule over an org-wide one', () => {
    const rules = [{ schoolId: null, id: 'org' }, { schoolId: 's1', id: 'school' }];
    expect(resolveRule('s1', rules)?.id).toBe('school');
  });

  it('falls back to the org-wide rule when no school-specific rule exists', () => {
    const rules = [{ schoolId: null, id: 'org' }, { schoolId: 's2', id: 'other-school' }];
    expect(resolveRule('s1', rules)?.id).toBe('org');
  });

  it('returns undefined when nothing matches (caller falls back to a system default)', () => {
    expect(resolveRule('s1', [{ schoolId: 's2', id: 'other' }])).toBeUndefined();
  });
});
