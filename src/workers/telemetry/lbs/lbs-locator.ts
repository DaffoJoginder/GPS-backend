import { createHash } from 'node:crypto';
import {
  LocatePausedError,
  type LbsScanInput,
  type LocateResult,
  type UnwiredLabsClient,
} from './unwired-labs.client.js';

export type LocatorResult = LocateResult | { kind: 'unavailable'; reason: string };

interface CacheClient {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, mode: 'EX', seconds: number): Promise<unknown>;
}

const CELL_TTL_S = 7 * 24 * 3600; // towers don't move
const WIFI_TTL_S = 24 * 3600; // access points do, occasionally
const MISS_TTL_S = 6 * 3600;

/**
 * Wraps the geolocation client with what keeps the bill down:
 * - identical scans are answered from a Valkey cache (key = hash of the
 *   request without the token), including "no match" answers;
 * - after a quota / token / scope error, lookups pause until the API can
 *   answer again (midnight UTC for the daily quota, 10 min otherwise).
 * Transient errors (rate limit, their 5xx, network) are re-thrown so the
 * stream message is retried.
 */
export class LbsLocator {
  private pausedUntil: Date | null = null;
  private pauseReason = '';

  constructor(
    private readonly client: UnwiredLabsClient,
    private readonly cache: CacheClient,
    private readonly log: { warn(msg: string): void; error(msg: string): void },
    private readonly now: () => Date = () => new Date(),
  ) {}

  async locate(scan: LbsScanInput): Promise<LocatorResult> {
    if (this.pausedUntil && this.now() < this.pausedUntil) {
      return { kind: 'unavailable', reason: this.pauseReason };
    }
    const body = this.client.buildRequest(scan);
    if (!body) return { kind: 'not_found' };
    const { token: _token, ...cacheable } = body;
    const key = `lbs:cache:${createHash('sha1').update(JSON.stringify(cacheable)).digest('hex')}`;

    const cached = await this.cache.get(key);
    if (cached === 'none') return { kind: 'not_found' };
    if (cached) return JSON.parse(cached) as LocateResult;

    let result: LocateResult;
    try {
      result = await this.client.locate(scan);
    } catch (error) {
      if (error instanceof LocatePausedError) {
        this.pausedUntil = error.retryAfter;
        this.pauseReason = error.message;
        this.log.error(`LBS geolocation paused until ${error.retryAfter.toISOString()}: ${error.message}`);
        return { kind: 'unavailable', reason: error.message };
      }
      throw error;
    }

    if (result.kind === 'not_found') {
      await this.cache.set(key, 'none', 'EX', MISS_TTL_S);
    } else {
      await this.cache.set(key, JSON.stringify(result), 'EX', 'wifi' in cacheable ? WIFI_TTL_S : CELL_TTL_S);
    }
    return result;
  }
}
