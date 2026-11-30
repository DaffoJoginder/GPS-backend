// npm run directory:sync — rebuilds the gateway's device directory in Valkey
// (bustrack:known:imei:*, bustrack:imei:vehicle:*) from Postgres and removes
// stale keys. Run after restoring or flushing Valkey; the worker also runs it
// at start (DIRECTORY_SYNC_ON_START).
import "dotenv/config";
import { loadConfig, setConfig } from "./config.js";
import { createDb } from "./core/db/index.js";
import { closeRedis, createRedis, redisKeys } from "./core/redis/index.js";
import {
  DevicesRepository,
  syncDeviceDirectory,
} from "./modules/platform/index.js";

const config = loadConfig();
setConfig(config);
const db = createDb(config.databaseUrl);
const redis = createRedis(config.redis.url);
const result = await syncDeviceDirectory(
  new DevicesRepository(db),
  redis,
  redisKeys(config.redis.keyPrefix),
);
console.log(
  `directory sync: ${result.known} known, ${result.mapped} mapped, ${result.removed} stale keys removed`,
);
await closeRedis(redis);
await db.destroy();
