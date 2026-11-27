import { describe, expect, it } from 'vitest';
import { assertSmsTemplateHasDltId } from './dlt-template.util.js';

describe('assertSmsTemplateHasDltId', () => {
  it('rejects an SMS template without a DLT id', () => {
    expect(() => assertSmsTemplateHasDltId('SMS', undefined)).toThrow();
    expect(() => assertSmsTemplateHasDltId('SMS', '')).toThrow();
  });

  it('accepts an SMS template with a DLT id', () => {
    expect(() => assertSmsTemplateHasDltId('SMS', '1707162line')).not.toThrow();
  });

  it('does not require a DLT id for non-SMS channels', () => {
    expect(() => assertSmsTemplateHasDltId('PUSH', undefined)).not.toThrow();
  });
});
