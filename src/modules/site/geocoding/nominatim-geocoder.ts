import { getLogger } from "../../../core/logger/index.js";
import {
  GeocoderUnavailableError,
  type GeocodeHit,
  type Geocoder,
} from "./geocoder.js";

export interface NominatimOptions {
  /** Base URL, e.g. https://nominatim.openstreetmap.org (no trailing slash). */
  url: string;
  /** Identifies the application (Nominatim usage policy); never personal data. */
  userAgent: string;
  /** Minimum gap between upstream requests from this process (the public server allows 1/s). */
  minIntervalMs?: number;
  timeoutMs?: number;
  /** How long an answer is reused for the same query. */
  cacheTtlMs?: number;
  cacheSize?: number;
  fetch?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

const MAX_RESULTS = 5;

/**
 * OpenStreetMap Nominatim search. Requests from this process are spaced at
 * least `minIntervalMs` apart (a queue, not a refusal) and identical queries
 * are answered from a small in-memory cache, to stay inside the public
 * server's usage policy; the route adds a per-user throttle on top.
 */
export class NominatimGeocoder implements Geocoder {
  private readonly minIntervalMs: number;
  private readonly timeoutMs: number;
  private readonly cacheTtlMs: number;
  private readonly cacheSize: number;
  private readonly fetchFn: typeof fetch;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly cache = new Map<
    string,
    { at: number; hits: GeocodeHit[] }
  >();
  /** Resolves when the previous upstream request may be followed by the next. */
  private queue: Promise<void> = Promise.resolve();
  private lastRequestAt = Number.NEGATIVE_INFINITY;

  constructor(private readonly options: NominatimOptions) {
    this.minIntervalMs = options.minIntervalMs ?? 1100;
    this.timeoutMs = options.timeoutMs ?? 5000;
    this.cacheTtlMs = options.cacheTtlMs ?? 24 * 60 * 60 * 1000;
    this.cacheSize = options.cacheSize ?? 500;
    this.fetchFn = options.fetch ?? fetch;
    this.now = options.now ?? Date.now;
    this.sleep =
      options.sleep ?? ((ms) => new Promise((done) => setTimeout(done, ms)));
  }

  async search(query: string): Promise<GeocodeHit[]> {
    const key = query.trim().toLowerCase();
    const cached = this.cache.get(key);
    if (cached && this.now() - cached.at < this.cacheTtlMs) return cached.hits;

    const hits = await this.throttled(() => this.request(query.trim()));
    if (this.cache.size >= this.cacheSize) {
      const oldest = this.cache.keys().next().value;
      if (oldest !== undefined) this.cache.delete(oldest);
    }
    this.cache.set(key, { at: this.now(), hits });
    return hits;
  }

  private throttled<T>(work: () => Promise<T>): Promise<T> {
    const run = this.queue.then(async () => {
      const wait = this.lastRequestAt + this.minIntervalMs - this.now();
      if (wait > 0) await this.sleep(wait);
      this.lastRequestAt = this.now();
      return work();
    });
    this.queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private async request(query: string): Promise<GeocodeHit[]> {
    const url = new URL(`${this.options.url}/search`);
    url.searchParams.set("q", query);
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("limit", String(MAX_RESULTS));
    let res: Response;
    try {
      res = await this.fetchFn(url, {
        headers: {
          "User-Agent": this.options.userAgent,
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      getLogger().warn({ err: error }, "geocoder request failed");
      throw new GeocoderUnavailableError(error);
    }
    if (!res.ok) {
      getLogger().warn({ status: res.status }, "geocoder answered an error");
      throw new GeocoderUnavailableError();
    }
    const body = (await res.json().catch(() => null)) as unknown;
    if (!Array.isArray(body)) throw new GeocoderUnavailableError();
    return body
      .map((row: { display_name?: unknown; lat?: unknown; lon?: unknown }) => ({
        address: typeof row.display_name === "string" ? row.display_name : "",
        latitude: Number(row.lat),
        longitude: Number(row.lon),
      }))
      .filter(
        (hit) =>
          hit.address !== "" &&
          Number.isFinite(hit.latitude) &&
          Number.isFinite(hit.longitude),
      )
      .slice(0, MAX_RESULTS);
  }
}
