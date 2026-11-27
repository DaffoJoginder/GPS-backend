import { describe, expect, it } from 'vitest';
import { isTransportSuspendedOn } from './holiday.util.js';

describe('isTransportSuspendedOn', () => {
  const holidays = [
    { date: '2026-12-25', suspendsTransport: true },
    { date: '2026-12-31', suspendsTransport: false },
  ];

  it('suspends transport on a matching date flagged true', () => {
    expect(isTransportSuspendedOn(holidays, '2026-12-25')).toBe(true);
  });

  it('does not suspend on a holiday flagged false', () => {
    expect(isTransportSuspendedOn(holidays, '2026-12-31')).toBe(false);
  });

  it('does not suspend on a date with no holiday row', () => {
    expect(isTransportSuspendedOn(holidays, '2026-01-01')).toBe(false);
  });
});
