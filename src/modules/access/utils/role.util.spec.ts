import { describe, expect, it } from 'vitest';
import { assertRoleIsEditable, assertRoleNotAssigned } from './role.util.js';

describe('assertRoleIsEditable', () => {
  it('allows editing a custom role', () => {
    expect(() => assertRoleIsEditable(false)).not.toThrow();
  });

  it('rejects editing a system role', () => {
    expect(() => assertRoleIsEditable(true)).toThrow(/ROLE_SYSTEM_READONLY|read-only/i);
  });
});

describe('assertRoleNotAssigned', () => {
  it('allows deleting an unassigned role', () => {
    expect(() => assertRoleNotAssigned(0)).not.toThrow();
  });

  it('rejects deleting a role still in use', () => {
    expect(() => assertRoleNotAssigned(3)).toThrow(/assigned/i);
  });
});
