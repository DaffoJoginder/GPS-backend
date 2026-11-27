import { describe, expect, it } from 'vitest';
import { isOutOfOrder } from './out-of-order.util.js';

describe('isOutOfOrder', () => {
  it('is never out of order when there is no prior state', () => {
    expect(isOutOfOrder(null, new Date('2026-09-23T07:00:00Z'))).toBe(false);
  });

  it('flags an incoming packet older than the current live state', () => {
    const current = new Date('2026-09-23T07:00:10Z');
    expect(isOutOfOrder(current, new Date('2026-09-23T07:00:05Z'))).toBe(true);
    expect(isOutOfOrder(current, new Date('2026-09-23T07:00:15Z'))).toBe(false);
  });
});
