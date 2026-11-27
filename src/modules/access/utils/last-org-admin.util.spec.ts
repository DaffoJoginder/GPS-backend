import { describe, expect, it } from 'vitest';
import { assertNotLastOrgAdmin } from './last-org-admin.util.js';

describe('assertNotLastOrgAdmin', () => {
  it('allows deactivation when other admins remain', () => {
    expect(() => assertNotLastOrgAdmin(2)).not.toThrow();
  });

  it('blocks deactivating the last active Org Admin', () => {
    expect(() => assertNotLastOrgAdmin(0)).toThrow(/at least one active org admin/i);
  });
});
