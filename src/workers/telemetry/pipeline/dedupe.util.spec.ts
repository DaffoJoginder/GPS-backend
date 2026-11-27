import { describe, expect, it } from 'vitest';
import { Deduper } from './dedupe.util.js';

describe('Deduper', () => {
  it('admits a new (deviceId, recordedAt) pair once', () => {
    const d = new Deduper();
    expect(d.admit('imei1', '2026-09-23T07:00:00Z')).toBe(true);
    expect(d.admit('imei1', '2026-09-23T07:00:00Z')).toBe(false);
  });

  it('treats different devices or timestamps as distinct', () => {
    const d = new Deduper();
    d.admit('imei1', '2026-09-23T07:00:00Z');
    expect(d.admit('imei2', '2026-09-23T07:00:00Z')).toBe(true);
    expect(d.admit('imei1', '2026-09-23T07:00:01Z')).toBe(true);
  });

  it('evicts the oldest entry once the bound is reached', () => {
    const d = new Deduper(2);
    d.admit('a', '1');
    d.admit('b', '1');
    d.admit('c', '1'); // evicts a:1
    expect(d.admit('a', '1')).toBe(true); // re-admitted
  });
});
