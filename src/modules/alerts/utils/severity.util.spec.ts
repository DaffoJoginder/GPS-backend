import { describe, expect, it } from 'vitest';
import { resolveSeverity } from './severity.util.js';

describe('resolveSeverity', () => {
  it('SOS is always CRITICAL even if a rule tries to override it', () => {
    expect(resolveSeverity('SOS', 'INFO')).toBe('CRITICAL');
  });

  it('uses the default severity when no override is given', () => {
    expect(resolveSeverity('LOW_BATTERY')).toBe('INFO');
    expect(resolveSeverity('TAMPER')).toBe('CRITICAL');
  });

  it('honors a rule override for non-SOS types', () => {
    expect(resolveSeverity('IDLE', 'WARNING')).toBe('WARNING');
  });
});
