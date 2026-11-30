import { Redis } from "ioredis";
import { redisKeys } from "../../src/core/redis/index.js";

/**
 * Tests use their own Valkey database (15), key prefix and stream names, so
 * they never touch a dev gateway's data on db 0.
 */
export const TEST_REDIS_URL =
  process.env.TEST_REDIS_URL ?? "redis://localhost:6379/15";
export const TEST_PREFIX = "bustrack-test:";
export const testKeys = redisKeys(TEST_PREFIX);

export function testRedis(): Redis {
  return new Redis(TEST_REDIS_URL, { maxRetriesPerRequest: 1 });
}

/** Deletes everything the tests wrote (only db 15 is used). */
export async function flushTestRedis(redis: Redis): Promise<void> {
  await redis.flushdb();
}
