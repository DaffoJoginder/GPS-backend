import { describe, expect, it } from 'vitest';
import { sanitizeAuditPayload } from './audit-sanitize.util.js';

describe('sanitizeAuditPayload', () => {
  it('returns null for empty input', () => {
    expect(sanitizeAuditPayload(null)).toBeNull();
  });

  it('wraps primitives', () => {
    expect(sanitizeAuditPayload('ok')).toEqual({ value: 'ok' });
  });

  it('redacts secret keys', () => {
    expect(sanitizeAuditPayload({ password: 'x', token: 'y', name: 'Priya' })).toEqual({
      password: '[redacted]',
      token: '[redacted]',
      name: 'Priya',
    });
  });
});
