/**
 * Unwired Labs LocationAPI client (docs.unwiredlabs.com/docs/geolocation).
 *
 * POST https://<region>.unwiredlabs.com/v2/process with JSON. The API answers
 * HTTP 200 even for errors, so `status` decides; 403 = token lacks the
 * geolocation scope, 500 = their server error.
 */

export interface LbsCell {
  lac: number;
  cid: number;
  signal: number | null;
}

export interface LbsScanInput {
  radio: 'gsm' | 'lte';
  mcc: number;
  mnc: number;
  /** Serving cell first. */
  cells: LbsCell[];
  wifi: { bssid: string; signal: number | null }[];
}

export type LocateResult =
  | { kind: 'found'; lat: number; lng: number; accuracyM: number; fallback: string | null }
  | { kind: 'not_found' };

/** Worth retrying later (rate limit, their server error, network). */
export class TransientLocateError extends Error {}

/**
 * Won't succeed until someone acts (bad token, missing scope, daily quota used
 * up). `retryAfter` says when lookups may resume.
 */
export class LocatePausedError extends Error {
  constructor(
    message: string,
    readonly retryAfter: Date,
  ) {
    super(message);
  }
}

/** Accepted ranges per radio (Cells docs). Out-of-range values make the request invalid. */
const LIMITS = {
  gsm: { cidMax: 65_535, signalMin: -113, signalMax: -51 },
  lte: { cidMax: 268_435_455, signalMin: -137, signalMax: -45 },
} as const;
const LAC_MAX = 65_533;
const MAX_CELLS = 7;
const MIN_WIFI = 2;
const MAX_WIFI = 15;

export interface UnwiredLabsOptions {
  token: string;
  region: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export class UnwiredLabsClient {
  /** Set when the account rejects Wi-Fi ("WiFi access not enabled"); later requests send cells only. */
  private wifiDisabled = false;

  constructor(private readonly opts: UnwiredLabsOptions) {}

  /** Builds the request body, or null when the scan has nothing the API accepts. */
  buildRequest(scan: LbsScanInput, includeWifi = !this.wifiDisabled): Record<string, unknown> | null {
    const limits = LIMITS[scan.radio];
    const cells = scan.cells
      .filter((c) => c.cid > 0 && c.cid <= limits.cidMax && c.lac >= 0 && c.lac <= LAC_MAX)
      .slice(0, MAX_CELLS)
      .map((c) => ({
        radio: scan.radio,
        mcc: scan.mcc,
        mnc: scan.mnc,
        lac: c.lac,
        cid: c.cid,
        ...(c.signal !== null && c.signal >= limits.signalMin && c.signal <= limits.signalMax ? { signal: c.signal } : {}),
      }));
    // Only bssid is sent: it is the one Wi-Fi field the docs list besides channel/frequency.
    const wifi = includeWifi ? scan.wifi.slice(0, MAX_WIFI).map((w) => ({ bssid: w.bssid })) : [];
    const useWifi = wifi.length >= MIN_WIFI;
    if (!cells.length && !useWifi) return null;
    return {
      token: this.opts.token,
      radio: scan.radio,
      mcc: scan.mcc,
      mnc: scan.mnc,
      ...(cells.length ? { cells } : {}),
      ...(useWifi ? { wifi } : {}),
      address: 0,
    };
  }

  async locate(scan: LbsScanInput): Promise<LocateResult> {
    const body = this.buildRequest(scan);
    if (!body) return { kind: 'not_found' };
    const response = await this.post(body);

    if (response.status === 'ok' && typeof response.lat === 'number' && typeof response.lon === 'number') {
      return {
        kind: 'found',
        lat: response.lat,
        lng: response.lon,
        accuracyM: typeof response.accuracy === 'number' ? response.accuracy : 0,
        fallback: typeof response.fallback === 'string' ? response.fallback : null,
      };
    }

    const message = String(response.message ?? 'unknown error');
    if (message === 'No matches found') return { kind: 'not_found' };
    if (message === 'WiFi access not enabled' && !this.wifiDisabled) {
      this.wifiDisabled = true;
      return this.locate(scan); // same scan, cells only
    }
    if (message.startsWith('Token balance over')) {
      throw new LocatePausedError(message, nextUtcMidnight());
    }
    if (message === 'Invalid token' || message === 'Access restricted' || message === 'No slots available' || message === 'Inactive device') {
      throw new LocatePausedError(message, new Date(Date.now() + 10 * 60_000));
    }
    if (message === 'Invalid request') {
      // Our request is wrong for this scan; retrying the same body won't help.
      return { kind: 'not_found' };
    }
    // Rate Limited Second, Internal server error, and anything new: retry later.
    throw new TransientLocateError(message);
  }

  private async post(body: Record<string, unknown>): Promise<Record<string, unknown>> {
    const doFetch = this.opts.fetchImpl ?? fetch;
    let res: Response;
    try {
      res = await doFetch(`https://${this.opts.region}.unwiredlabs.com/v2/process`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(this.opts.timeoutMs ?? 5_000),
      });
    } catch (error) {
      throw new TransientLocateError(`network: ${(error as Error).message}`);
    }
    if (res.status === 403) throw new LocatePausedError('Access restricted', new Date(Date.now() + 10 * 60_000));
    if (res.status >= 500) throw new TransientLocateError(`HTTP ${res.status}`);
    try {
      return (await res.json()) as Record<string, unknown>;
    } catch {
      throw new TransientLocateError(`unreadable response (HTTP ${res.status})`);
    }
  }
}

/** The daily balance resets at 00:00 UTC (Errors docs). */
function nextUtcMidnight(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
}
