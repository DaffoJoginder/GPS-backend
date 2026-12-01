import "dotenv/config";
import { createServer } from "node:http";
import { createAuthDeps, createRealtimeAuthorizer } from "./api.router.js";
import { createApp } from "./app.js";
import { loadConfig, setConfig } from "./config.js";
import { createDb } from "./core/db/index.js";
import { createMetricsRegistry } from "./core/metrics/index.js";
import { getLogger } from "./core/logger/index.js";
import {
  attachRealtime,
  ValkeyRealtimePublisher,
  ValkeyRealtimeSubscriber,
} from "./core/realtime/index.js";
import { closeRedis, createRedis, redisKeys } from "./core/redis/index.js";
import { ValkeyDeviceDirectory } from "./modules/platform/index.js";
import { createTripScheduler } from "./modules/transport/index.js";

const config = loadConfig();
setConfig(config);
const db = createDb(config.databaseUrl);
const keys = redisKeys(config.redis.keyPrefix);
const redis = createRedis(config.redis.url);
const logger = getLogger();

// Prometheus registry for GET /metrics (HTTP metrics + the trip scheduler).
const metrics = createMetricsRegistry();
const server = createServer(
  createApp({
    db,
    metrics,
    deviceDirectory: new ValkeyDeviceDirectory(redis, keys),
    // Alerts acknowledged/resolved and field SOS reach every instance's sockets.
    realtimePublisher: new ValkeyRealtimePublisher(redis, keys),
  }),
);

// Live updates at ws://…/ws. Events come from the telemetry worker through
// Valkey pub/sub, so every API instance serves its own sockets.
const { verifier, resolver } = createAuthDeps(db);
const realtime = attachRealtime(server, {
  verifier,
  resolver,
  authorizer: createRealtimeAuthorizer(db),
  subscriber: new ValkeyRealtimeSubscriber(createRedis(config.redis.url), keys),
  allowedOrigins: config.corsOrigins,
});

server.listen(config.port, () => {
  logger.info(`gps-backend listening on http://localhost:${config.port}`);
});

// Trip generation + missed/auto-end. Every instance runs it; a Postgres
// advisory lock lets one tick at a time do the work (modules/transport).
const scheduler = config.tripScheduler.enabled
  ? createTripScheduler(db, logger, config.tripScheduler.intervalSeconds * 1000)
  : null;
scheduler?.start();
if (scheduler) {
  const lastRun = metrics.gauge(
    "bustrack_job_last_run_timestamp_seconds",
    "Unix time a background loop last finished a run in this process.",
  );
  metrics.collect(() => {
    if (scheduler.lastRunAt) {
      lastRun.set(
        { job: "trip-scheduler" },
        Math.floor(scheduler.lastRunAt.getTime() / 1000),
      );
    }
  });
}

async function shutdown(signal: string) {
  logger.info({ signal }, "shutting down");
  scheduler?.stop();
  await realtime.close();
  server.close();
  await closeRedis(redis);
  await db.destroy();
  process.exit(0);
}
process.once("SIGTERM", () => void shutdown("SIGTERM"));
process.once("SIGINT", () => void shutdown("SIGINT"));
