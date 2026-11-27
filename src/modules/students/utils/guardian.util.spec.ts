import { describe, expect, it } from 'vitest';
import { assertHasAlertRecipient } from './guardian.util.js';

describe('assertHasAlertRecipient', () => {
  it('passes when at least one guardian receives alerts', () => {
    expect(() =>
      assertHasAlertRecipient([{ receivesAlerts: false }, { receivesAlerts: true }]),
    ).not.toThrow();
  });

  it('rejects when no guardian receives alerts', () => {
    expect(() => assertHasAlertRecipient([{ receivesAlerts: false }])).toThrow();
    expect(() => assertHasAlertRecipient([])).toThrow();
  });
});
