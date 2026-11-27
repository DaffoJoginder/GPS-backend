import { describe, expect, it } from 'vitest';
import { assertValidHistoryRange } from './history-range.util.js';

describe('assertValidHistoryRange', () => {
  it('accepts a sane range', () => {
    expect(() =>
      assertValidHistoryRange(new Date('2026-09-01'), new Date('2026-09-02')),
    ).not.toThrow();
  });

  it('rejects from >= to', () => {
    expect(() => assertValidHistoryRange(new Date('2026-09-02'), new Date('2026-09-01'))).toThrow();
    expect(() => assertValidHistoryRange(new Date('2026-09-01'), new Date('2026-09-01'))).toThrow();
  });

  it('rejects a range over 31 days', () => {
    expect(() => assertValidHistoryRange(new Date('2026-01-01'), new Date('2026-06-01'))).toThrow();
  });
});
