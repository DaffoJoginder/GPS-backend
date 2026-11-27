import { describe, expect, it } from 'vitest';
import { backoffSeconds, shouldMoveToDlq } from './retry-backoff.util.js';

describe('backoffSeconds', () => {
  it('doubles each attempt', () => {
    expect(backoffSeconds(0)).toBe(30);
    expect(backoffSeconds(1)).toBe(60);
    expect(backoffSeconds(2)).toBe(120);
  });
});

describe('shouldMoveToDlq', () => {
  it('moves to DLQ once the 3rd attempt has been made', () => {
    expect(shouldMoveToDlq(2)).toBe(false);
    expect(shouldMoveToDlq(3)).toBe(true);
  });
});
