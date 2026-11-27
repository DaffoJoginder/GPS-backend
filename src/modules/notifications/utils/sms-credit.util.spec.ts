import { describe, expect, it } from 'vitest';
import { hasSmsCredits, resolveChannelOnSmsExhausted } from './sms-credit.util.js';

describe('hasSmsCredits', () => {
  it('has credits when remaining >= cost', () => {
    expect(hasSmsCredits(5, 1)).toBe(true);
    expect(hasSmsCredits(0, 1)).toBe(false);
  });
});

describe('resolveChannelOnSmsExhausted', () => {
  it('falls back SMS to push without losing the other channels (acceptance criterion)', () => {
    expect(resolveChannelOnSmsExhausted(['SMS', 'PUSH', 'IN_APP'])).toEqual(['PUSH', 'PUSH', 'IN_APP']);
  });
});
