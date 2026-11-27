import { describe, expect, it } from 'vitest';
import { resolveTemplate } from './template-resolution.util.js';

const templates = [
  { eventCode: 'TRIP_STARTED', channel: 'PUSH', language: 'en', isSystem: true, body: 'system-en' },
  { eventCode: 'TRIP_STARTED', channel: 'PUSH', language: 'en', isSystem: false, body: 'tenant-en' },
  { eventCode: 'TRIP_STARTED', channel: 'PUSH', language: 'hi', isSystem: true, body: 'system-hi' },
];

describe('resolveTemplate', () => {
  it('prefers a tenant template over the system one for the same code/channel/language', () => {
    expect(resolveTemplate(templates, 'TRIP_STARTED', 'PUSH', 'en')?.body).toBe('tenant-en');
  });

  it('uses the system template when no tenant override exists for that language', () => {
    expect(resolveTemplate(templates, 'TRIP_STARTED', 'PUSH', 'hi')?.body).toBe('system-hi');
  });

  it('falls back to the fallback language when the preferred language has no template', () => {
    expect(resolveTemplate(templates, 'TRIP_STARTED', 'PUSH', 'fr')?.body).toBe('tenant-en');
  });

  it('returns undefined when nothing matches at all', () => {
    expect(resolveTemplate(templates, 'VEHICLE_AT_STOP', 'SMS', 'en')).toBeUndefined();
  });
});
