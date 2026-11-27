import { describe, expect, it } from 'vitest';
import { isOverCapacity } from './seating-capacity.util.js';

describe('isOverCapacity', () => {
  it('flags when assigned students exceed seating capacity', () => {
    expect(isOverCapacity(40, 41)).toBe(true);
    expect(isOverCapacity(40, 40)).toBe(false);
    expect(isOverCapacity(40, 10)).toBe(false);
  });
});
