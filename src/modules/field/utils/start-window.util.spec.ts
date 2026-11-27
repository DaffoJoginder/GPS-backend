import { describe, expect, it } from 'vitest';
import { canStartWithoutApproval } from './start-window.util.js';

describe('canStartWithoutApproval', () => {
  const planned = new Date('2026-09-24T01:30:00.000Z');

  it('allows 30 minutes before planned start', () => {
    expect(canStartWithoutApproval(planned, new Date('2026-09-24T01:00:00.000Z'))).toBe(true);
  });

  it('allows 60 minutes after planned start', () => {
    expect(canStartWithoutApproval(planned, new Date('2026-09-24T02:30:00.000Z'))).toBe(true);
  });

  it('rejects outside the window', () => {
    expect(canStartWithoutApproval(planned, new Date('2026-09-24T00:50:00.000Z'))).toBe(false);
    expect(canStartWithoutApproval(planned, new Date('2026-09-24T02:31:00.000Z'))).toBe(false);
  });
});
