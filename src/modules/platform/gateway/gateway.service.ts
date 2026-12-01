import { HttpError } from "../../../core/http/index.js";
import { getLogger } from "../../../core/logger/index.js";
import { MessageKey } from "../../../i18n/message-keys.js";

/** Streams the gateway's /events endpoint can read. */
export const GATEWAY_STREAMS = [
  "positions",
  "status",
  "alarms",
  "lbs",
] as const;
export type GatewayStream = (typeof GATEWAY_STREAMS)[number];

const TIMEOUT_MS = 5000;

/**
 * Server-side proxy to the GPS gateway's admin HTTP API (review C9: the old
 * platform screen called it from the browser, so it had to be reachable from
 * the internet with no auth). Only platform staff reach these routes; the
 * gateway's admin port can stay on the private network.
 */
export class GatewayService {
  /** `token` is sent as `Authorization: Bearer` (the gateway's ADMIN_TOKEN). */
  constructor(
    private readonly baseUrl: string | null,
    private readonly token: string | null = null,
  ) {}

  private async get(path: string): Promise<unknown> {
    if (!this.baseUrl) {
      throw new HttpError(503, MessageKey.PLATFORM_GATEWAY_NOT_CONFIGURED);
    }
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}${path}`, {
        headers: {
          accept: "application/json",
          ...(this.token ? { authorization: `Bearer ${this.token}` } : {}),
        },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (err) {
      getLogger().warn({ err, path }, "gateway admin request failed");
      throw new HttpError(502, MessageKey.PLATFORM_GATEWAY_UNAVAILABLE);
    }
    const body: unknown = await res.json().catch(() => undefined);
    if (!res.ok || body === null || typeof body !== "object") {
      getLogger().warn(
        { status: res.status, path },
        "gateway admin returned an error",
      );
      throw new HttpError(502, MessageKey.PLATFORM_GATEWAY_UNAVAILABLE);
    }
    return body;
  }

  /** `{ data: [...] }` lists from the gateway, unwrapped. */
  private async list(path: string): Promise<unknown[]> {
    const body = (await this.get(path)) as { data?: unknown };
    if (!Array.isArray(body.data)) {
      throw new HttpError(502, MessageKey.PLATFORM_GATEWAY_UNAVAILABLE);
    }
    return body.data;
  }

  health(): Promise<unknown> {
    return this.get("/health");
  }

  metrics(): Promise<unknown> {
    return this.get("/metrics");
  }

  sessions(): Promise<unknown[]> {
    return this.list("/sessions");
  }

  events(stream: GatewayStream, count: number): Promise<unknown[]> {
    const qs = new URLSearchParams({ stream, count: String(count) });
    return this.list(`/events?${qs.toString()}`);
  }
}
