import type { Redis } from "ioredis";
import { getLogger } from "../logger/index.js";
import type { RedisKeys } from "../redis/index.js";

/**
 * One live event for the sockets of an organisation. `rooms` are the rooms it
 * belongs to (`org:…`, `site:…`, `vehicle:…`, `route:…`); a socket gets the
 * event once if it joined any of them, and never unless its actor belongs to
 * `orgId`.
 */
export interface RealtimeEvent {
  type: string;
  orgId: string;
  rooms: string[];
  data: unknown;
}

export interface RealtimePublisher {
  publish(event: RealtimeEvent): Promise<void>;
}

export interface RealtimeSubscriber {
  /** Starts delivering events to `handler`; resolves once subscribed. */
  subscribe(handler: (event: RealtimeEvent) => void): Promise<void>;
  close(): Promise<void>;
}

/** Publishes on `<prefix>live:<orgId>` (the telemetry worker, any API instance). */
export class ValkeyRealtimePublisher implements RealtimePublisher {
  constructor(
    private readonly redis: Redis,
    private readonly keys: RedisKeys,
  ) {}

  async publish(event: RealtimeEvent): Promise<void> {
    await this.redis.publish(
      this.keys.liveChannel(event.orgId),
      JSON.stringify(event),
    );
  }
}

/**
 * Every API instance pattern-subscribes to `<prefix>live:*` on its own
 * connection, so an event published by any worker reaches the sockets of
 * every instance.
 */
export class ValkeyRealtimeSubscriber implements RealtimeSubscriber {
  constructor(
    private readonly redis: Redis,
    private readonly keys: RedisKeys,
  ) {}

  async subscribe(handler: (event: RealtimeEvent) => void): Promise<void> {
    this.redis.on(
      "pmessage",
      (_pattern: string, channel: string, raw: string) => {
        let event: RealtimeEvent;
        try {
          event = JSON.parse(raw) as RealtimeEvent;
        } catch {
          return;
        }
        if (
          typeof event?.type !== "string" ||
          typeof event.orgId !== "string" ||
          !Array.isArray(event.rooms) ||
          channel !== this.keys.liveChannel(event.orgId)
        ) {
          return;
        }
        try {
          handler(event);
        } catch (err) {
          getLogger().error({ err }, "realtime delivery failed");
        }
      },
    );
    await this.redis.psubscribe(this.keys.livePattern);
  }

  async close(): Promise<void> {
    try {
      await this.redis.quit();
    } catch {
      this.redis.disconnect();
    }
  }
}

/** In-process bus for tests and single-process setups. */
export class MemoryRealtimeBus
  implements RealtimePublisher, RealtimeSubscriber
{
  private readonly handlers = new Set<(event: RealtimeEvent) => void>();
  readonly published: RealtimeEvent[] = [];

  async publish(event: RealtimeEvent): Promise<void> {
    this.published.push(event);
    for (const handler of this.handlers) handler(event);
  }

  async subscribe(handler: (event: RealtimeEvent) => void): Promise<void> {
    this.handlers.add(handler);
  }

  async close(): Promise<void> {
    this.handlers.clear();
  }
}
