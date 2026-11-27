import { describe, expect, it } from 'vitest';
import { assertValidSlugFormat } from './slug.util.js';

describe('assertValidSlugFormat', () => {
  it('accepts a well-formed slug', () => {
    expect(() => assertValidSlugFormat('dps')).not.toThrow();
    expect(() => assertValidSlugFormat('north-campus-2')).not.toThrow();
  });

  it.each(['ab', 'A'.repeat(31), 'DPS', 'has space', 'has_underscore'])(
    'rejects %s as a bad format',
    (slug) => {
      expect(() => assertValidSlugFormat(slug)).toThrow(/ORG_SLUG_INVALID|slug/i);
    },
  );

  // 'ws' is deliberately excluded here: at 2 chars it already fails the length rule,
  // so it is rejected as ORG_SLUG_INVALID before the reserved-word check ever runs.
  it.each(['www', 'api', 'app', 'admin'])('rejects the reserved word %s', (slug) => {
    expect(() => assertValidSlugFormat(slug)).toThrow(/reserved/i);
  });
});
