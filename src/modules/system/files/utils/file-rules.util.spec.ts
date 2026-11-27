import { describe, expect, it } from 'vitest';
import { assertMimeAndSize, buildStorageKey, mimeExtension } from './file-rules.util.js';

describe('assertMimeAndSize', () => {
  it('allows a small JPEG', () => {
    expect(() => assertMimeAndSize('image/jpeg', 1024)).not.toThrow();
  });

  it('rejects an unknown MIME type', () => {
    expect(() => assertMimeAndSize('application/zip', 100)).toThrow();
  });

  it('rejects an image over 5 MB', () => {
    expect(() => assertMimeAndSize('image/png', 5 * 1024 * 1024 + 1)).toThrow();
  });
});

describe('buildStorageKey', () => {
  it('uses org / purpose / year / month / uuid.ext', () => {
    const key = buildStorageKey('org-1', 'import', 'roster.csv', 'text/csv', new Date('2026-09-24T00:00:00Z'));
    expect(key).toMatch(/^org\/org-1\/import\/2026\/09\/[0-9a-f-]{36}\.csv$/);
  });
});

describe('mimeExtension', () => {
  it('maps known types', () => {
    expect(mimeExtension('image/jpeg')).toBe('jpg');
    expect(mimeExtension('text/csv')).toBe('csv');
    expect(mimeExtension('application/octet-stream')).toBe('bin');
  });
});
