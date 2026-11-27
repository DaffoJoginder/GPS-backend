import { describe, expect, it, vi } from 'vitest';
import { LbsLocator } from './lbs-locator.js';
import { LocatePausedError, TransientLocateError, UnwiredLabsClient, type LbsScanInput } from './unwired-labs.client.js';

const gsmScan: LbsScanInput = {
  radio: 'gsm',
  mcc: 460,
  mnc: 0,
  cells: [
    { lac: 10342, cid: 3873, signal: -50 }, // -50 is outside GSM's -113..-51: signal dropped, cell kept
    { lac: 10342, cid: 3871, signal: -80 },
    { lac: 10342, cid: 0, signal: -90 }, // empty slot: dropped
  ],
  wifi: [
    { bssid: '14:75:90:5b:d3:0e', signal: -37 },
    { bssid: '00:1e:10:bb:f7:63', signal: -93 },
  ],
};

/** Fake fetch returning the given JSON bodies in order. */
function fakeFetch(...bodies: (Record<string, unknown> | { httpStatus: number })[]) {
  const calls: Record<string, unknown>[] = [];
  const impl = vi.fn(async (_url: string, init: RequestInit) => {
    calls.push(JSON.parse(String(init.body)));
    const next = bodies.shift()!;
    if ('httpStatus' in next) return new Response('', { status: next.httpStatus as number });
    return new Response(JSON.stringify(next), { status: 200 });
  });
  return { impl: impl as unknown as typeof fetch, calls, mock: impl };
}

const client = (f: ReturnType<typeof fakeFetch>) => new UnwiredLabsClient({ token: 'tok', region: 'eu1', fetchImpl: f.impl });

describe('UnwiredLabsClient request', () => {
  it('sends radio, per-cell mcc/mnc, in-range signals only, bssid-only Wi-Fi, no address', async () => {
    const f = fakeFetch({ status: 'ok', lat: 22.5, lon: 113.9, accuracy: 850 });
    await client(f).locate(gsmScan);
    expect(f.mock.mock.calls[0][0]).toBe('https://eu1.unwiredlabs.com/v2/process');
    expect(f.calls[0]).toEqual({
      token: 'tok',
      radio: 'gsm',
      mcc: 460,
      mnc: 0,
      cells: [
        { radio: 'gsm', mcc: 460, mnc: 0, lac: 10342, cid: 3873 },
        { radio: 'gsm', mcc: 460, mnc: 0, lac: 10342, cid: 3871, signal: -80 },
      ],
      wifi: [{ bssid: '14:75:90:5b:d3:0e' }, { bssid: '00:1e:10:bb:f7:63' }],
      address: 0,
    });
  });

  it('omits Wi-Fi when fewer than 2 access points, and sends at most 7 cells', () => {
    const c = new UnwiredLabsClient({ token: 't', region: 'us1' });
    const body = c.buildRequest({
      ...gsmScan,
      cells: Array.from({ length: 9 }, (_, i) => ({ lac: 1, cid: i + 1, signal: null })),
      wifi: [{ bssid: 'aa:bb:cc:dd:ee:ff', signal: null }],
    })!;
    expect(body.wifi).toBeUndefined();
    expect((body.cells as unknown[]).length).toBe(7);
  });

  it('returns null (no API call) when nothing usable is left', () => {
    const c = new UnwiredLabsClient({ token: 't', region: 'us1' });
    expect(c.buildRequest({ ...gsmScan, cells: [{ lac: 1, cid: 70000, signal: null }], wifi: [] })).toBeNull();
  });
});

describe('UnwiredLabsClient responses', () => {
  it('maps ok to a found result (lon → lng)', async () => {
    const f = fakeFetch({ status: 'ok', lat: 22.5, lon: 113.9, accuracy: 850, fallback: 'lacf' });
    expect(await client(f).locate(gsmScan)).toEqual({ kind: 'found', lat: 22.5, lng: 113.9, accuracyM: 850, fallback: 'lacf' });
  });

  it('treats "No matches found" and "Invalid request" as not found', async () => {
    expect(await client(fakeFetch({ status: 'error', message: 'No matches found' })).locate(gsmScan)).toEqual({ kind: 'not_found' });
    expect(await client(fakeFetch({ status: 'error', message: 'Invalid request' })).locate(gsmScan)).toEqual({ kind: 'not_found' });
  });

  it('retries cells-only once when Wi-Fi is not enabled, and keeps Wi-Fi off afterwards', async () => {
    const f = fakeFetch(
      { status: 'error', message: 'WiFi access not enabled' },
      { status: 'ok', lat: 1, lon: 2, accuracy: 1500 },
      { status: 'ok', lat: 1, lon: 2, accuracy: 1500 },
    );
    const c = client(f);
    expect(await c.locate(gsmScan)).toMatchObject({ kind: 'found' });
    expect(f.calls[1].wifi).toBeUndefined();
    await c.locate(gsmScan);
    expect(f.calls[2].wifi).toBeUndefined();
  });

  it('pauses until midnight UTC when the daily balance is used up', async () => {
    const f = fakeFetch({ status: 'error', message: 'Token balance over; you have used up all your requests for today' });
    const error = await client(f).locate(gsmScan).catch((e) => e);
    expect(error).toBeInstanceOf(LocatePausedError);
    expect((error as LocatePausedError).retryAfter.getUTCHours()).toBe(0);
  });

  it('pauses on an invalid token or a 403', async () => {
    await expect(client(fakeFetch({ status: 'error', message: 'Invalid token' })).locate(gsmScan)).rejects.toBeInstanceOf(LocatePausedError);
    await expect(client(fakeFetch({ httpStatus: 403 })).locate(gsmScan)).rejects.toBeInstanceOf(LocatePausedError);
  });

  it('treats rate limits, 500s and unknown messages as transient', async () => {
    await expect(client(fakeFetch({ status: 'error', message: 'Rate Limited Second' })).locate(gsmScan)).rejects.toBeInstanceOf(TransientLocateError);
    await expect(client(fakeFetch({ httpStatus: 500 })).locate(gsmScan)).rejects.toBeInstanceOf(TransientLocateError);
    await expect(client(fakeFetch({ status: 'error', message: 'Something new' })).locate(gsmScan)).rejects.toBeInstanceOf(TransientLocateError);
  });
});

describe('LbsLocator', () => {
  function setup(...bodies: Parameters<typeof fakeFetch>) {
    const f = fakeFetch(...bodies);
    const store = new Map<string, string>();
    const cache = {
      get: vi.fn(async (k: string) => store.get(k) ?? null),
      set: vi.fn(async (k: string, v: string, _mode: 'EX', ttl: number) => {
        store.set(k, v);
        return ttl;
      }),
    };
    const log = { warn: vi.fn(), error: vi.fn() };
    return { locator: new LbsLocator(client(f), cache, log), f, cache, log };
  }

  it('answers a repeated scan from the cache (one API call)', async () => {
    const { locator, f, cache } = setup({ status: 'ok', lat: 1, lon: 2, accuracy: 300 });
    await locator.locate(gsmScan);
    expect(await locator.locate(gsmScan)).toMatchObject({ kind: 'found', lat: 1, lng: 2 });
    expect(f.mock).toHaveBeenCalledTimes(1);
    expect(cache.set.mock.calls[0][3]).toBe(24 * 3600); // has Wi-Fi → 1 day
  });

  it('caches "no match" too', async () => {
    const { locator, f } = setup({ status: 'error', message: 'No matches found' });
    await locator.locate(gsmScan);
    expect(await locator.locate(gsmScan)).toEqual({ kind: 'not_found' });
    expect(f.mock).toHaveBeenCalledTimes(1);
  });

  it('caches cell-only answers for 7 days', async () => {
    const { locator, cache } = setup({ status: 'ok', lat: 1, lon: 2, accuracy: 1200 });
    await locator.locate({ ...gsmScan, wifi: [] });
    expect(cache.set.mock.calls[0][3]).toBe(7 * 24 * 3600);
  });

  it('stops calling the API after a quota error, and reports unavailable', async () => {
    const { locator, f, log } = setup({ status: 'error', message: 'Token balance over; you have used up all your requests for today' });
    expect(await locator.locate(gsmScan)).toMatchObject({ kind: 'unavailable' });
    expect(await locator.locate({ ...gsmScan, mcc: 404 })).toMatchObject({ kind: 'unavailable' });
    expect(f.mock).toHaveBeenCalledTimes(1);
    expect(log.error).toHaveBeenCalledOnce();
  });

  it('re-throws transient errors so the message is retried', async () => {
    const { locator } = setup({ status: 'error', message: 'Rate Limited Second' });
    await expect(locator.locate(gsmScan)).rejects.toBeInstanceOf(TransientLocateError);
  });
});
