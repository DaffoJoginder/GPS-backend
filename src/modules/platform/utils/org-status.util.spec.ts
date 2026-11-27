import { describe, expect, it } from 'vitest';
import { assertOrgStatusTransition } from './org-status.util.js';

describe('assertOrgStatusTransition', () => {
  it('allows TRIAL -> ACTIVE via ACTIVATE', () => {
    expect(assertOrgStatusTransition('TRIAL', 'ACTIVATE')).toBe('ACTIVE');
  });

  it('allows ACTIVE -> SUSPENDED -> ACTIVE via SUSPEND then REACTIVATE', () => {
    expect(assertOrgStatusTransition('ACTIVE', 'SUSPEND')).toBe('SUSPENDED');
    expect(assertOrgStatusTransition('SUSPENDED', 'REACTIVATE')).toBe('ACTIVE');
  });

  it('allows CANCEL from any non-terminal status', () => {
    expect(assertOrgStatusTransition('TRIAL', 'CANCEL')).toBe('CANCELLED');
    expect(assertOrgStatusTransition('ACTIVE', 'CANCEL')).toBe('CANCELLED');
    expect(assertOrgStatusTransition('SUSPENDED', 'CANCEL')).toBe('CANCELLED');
  });

  it('rejects REACTIVATE when not SUSPENDED', () => {
    expect(() => assertOrgStatusTransition('ACTIVE', 'REACTIVATE')).toThrow();
  });

  it('rejects any transition once CANCELLED', () => {
    expect(() => assertOrgStatusTransition('CANCELLED', 'ACTIVATE')).toThrow();
    expect(() => assertOrgStatusTransition('CANCELLED', 'SUSPEND')).toThrow();
  });
});
