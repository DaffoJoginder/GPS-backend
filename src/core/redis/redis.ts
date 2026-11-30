import { Redis, type RedisOptions } from "ioredis";
import { getLogger } from "../logger/index.js";

export type { Redis } from "ioredis";

/**
 * A Valkey/Redis connection. Keys are prefixed by the caller (`keys.ts`), not
 * by ioredis' `keyPrefix`, because stream names are shared with the gateway
 * unprefixed. Commands fail fast (one retry) instead of queueing forever, so
 * a Valkey outage surfaces as an error the caller handles (a device change
 * rolls back; a stream message stays pending).
 */
export function createRedis(url: string, options: RedisOptions = {}): Redis {
  const client = new Redis(url, {
    maxRetriesPerRequest: 1,
    lazyConnect: false,
    ...options,
  });
  client.on("error", (err: Error) =>
    getLogger().warn({ err: err.message }, "valkey connection error"),
  );
  return client;
}

/** Closes a connection, falling back to a hard disconnect if QUIT can't be sent. */
export async function closeRedis(client: Redis): Promise<void> {
  try {
    await client.quit();
  } catch {
    client.disconnect();
  }
}
