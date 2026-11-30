// The telemetry worker: its own process (npm run worker / node dist/worker.js),
// scaled independently of the API. Consumes the gateway's Valkey streams into
// Postgres and publishes live events for the API's sockets; also dispatches
// domain events to subscribers, sends notifications, runs report exports and
// retention jobs, and serves Prometheus metrics on WORKER_METRICS_PORT.
import "dotenv/config";
import { loadConfig, setConfig } from "./config.js";
import { createDb } from "./core/db/index.js";
import { getLogger } from "./core/logger/index.js";
import { ValkeyRealtimePublisher } from "./core/realtime/index.js";
import { closeRedis, createRedis, redisKeys } from "./core/redis/index.js";
import {
  DevicesRepository,
  syncDeviceDirectory,
} from "./modules/platform/index.js";
import { createMailProvider } from "./core/mail/index.js";
import { createPushProvider } from "./core/push/index.js";
import { createSmsProvider } from "./core/sms/index.js";
import { createAlertEngine } from "./modules/alert/index.js";
import { createDeliveryWorker } from "./modules/notification/index.js";
import { createEntitlementsProvider } from "./modules/platform/index.js";
import {
  createTelemetryWorker,
  createTripRealtimeSubscriber,
  positionsRetentionJob,
} from "./modules/tracking/index.js";
import {
  DomainEventDispatcher,
  SubscriberRegistry,
  domainEventRetentionJob,
} from "./core/events/index.js";
import { startMetricsServer } from "./core/metrics/index.js";
import { createWorkerMetrics } from "./worker-metrics.js";
import { createFileStorage } from "./core/storage/index.js";
import { notificationRetentionJob } from "./modules/notification/index.js";
import {
  createExportWorker,
  exportRetentionJob,
} from "./modules/report/index.js";
import {
  createMaintenanceScheduler,
  rateLimitCleanupJob,
} from "./modules/system/index.js";

const config = loadConfig();
setConfig(config);
const logger = getLogger();
const db = createDb(config.databaseUrl);
const keys = redisKeys(config.redis.keyPrefix);
const redis = createRedis(config.redis.url);

if (config.telemetry.directorySyncOnStart) {
  // Rebuild the gateway allow-list from Postgres (e.g. after a Valkey flush).
  const result = await syncDeviceDirectory(
    new DevicesRepository(db),
    redis,
    keys,
  );
  logger.info(result, "device directory synced");
}

const publisher = new ValkeyRealtimePublisher(redis, keys);

// Alerts: overspeed / battery / power from telemetry, device alarms, and the
// offline sweep (one instance at a time). Their notifications go to the
// outbox in the same transaction; the delivery worker sends them.
const alertEngine = createAlertEngine({
  db,
  entitlements: createEntitlementsProvider(db),
  publisher,
  logger,
  maxAttempts: config.notifications.deliveryMaxAttempts,
  sweepIntervalSeconds: config.alerts.sweepIntervalSeconds,
  offlineMaxAgeHours: config.alerts.offlineMaxAgeHours,
});
const delivery = config.notifications.deliveryEnabled
  ? createDeliveryWorker({
      db,
      sms: createSmsProvider(config),
      mail: createMailProvider(config),
      push: createPushProvider(config),
      logger,
      intervalMs: config.notifications.deliveryIntervalMs,
      batchSize: config.notifications.deliveryBatchSize,
    })
  : null;

// Report exports (SKIP LOCKED claims, so any number of workers) and the
// retention jobs (each behind an advisory lock: one instance at a time).
const storage = createFileStorage(config.storage);
const exports = config.reports.exportEnabled
  ? createExportWorker({
      db,
      storage,
      logger,
      offlineSeconds: config.telemetry.liveOfflineSeconds,
      intervalMs: config.reports.exportIntervalMs,
      maxRows: config.reports.exportMaxRows,
      retentionDays: config.reports.exportRetentionDays,
    })
  : null;
const maintenance = config.maintenance.enabled
  ? createMaintenanceScheduler({
      db,
      logger,
      intervalSeconds: config.maintenance.intervalSeconds,
      jobs: [
        rateLimitCleanupJob,
        notificationRetentionJob(config.maintenance.notificationRetentionDays),
        exportRetentionJob(storage),
        domainEventRetentionJob(config.maintenance.domainEventRetentionDays),
        positionsRetentionJob(config.maintenance.positionsRetentionMonths),
      ],
    })
  : null;

// Domain events (transactional outbox): modules export their subscribers
// and they are registered here, so core never imports a module.
const subscribers = new SubscriberRegistry().register(
  createTripRealtimeSubscriber(publisher),
);
const dispatcher = config.domainEvents.enabled
  ? new DomainEventDispatcher(db, subscribers, logger, {
      intervalMs: config.domainEvents.intervalMs,
      batchSize: config.domainEvents.batchSize,
      maxAttempts: config.domainEvents.maxAttempts,
    })
  : null;

const worker = createTelemetryWorker({
  db,
  connect: () => createRedis(config.redis.url),
  keys,
  publisher,
  config: config.telemetry,
  logger,
  alarmSink: alertEngine,
  observer: alertEngine,
});
await worker.start();
alertEngine.start();
delivery?.start();
exports?.start();
maintenance?.start();
dispatcher?.start();

const metricsServer =
  config.metrics.workerPort > 0
    ? await startMetricsServer({
        registry: createWorkerMetrics({
          db,
          telemetry: worker,
          dispatcher,
          delivery,
          exports,
          jobs: {
            maintenance: () => maintenance?.lastRunAt ?? null,
            "alert-sweep": () => alertEngine.lastSweepAt,
          },
        }),
        port: config.metrics.workerPort,
        host: config.metrics.workerHost,
        token: config.metrics.token,
      })
    : null;
if (metricsServer) {
  logger.info(
    { port: config.metrics.workerPort },
    "worker metrics listening on /metrics",
  );
}

const statsTimer = setInterval(
  () =>
    logger.info(
      {
        ...worker.stats,
        delivery: delivery?.stats,
        exports: exports?.stats,
        domainEvents: dispatcher?.stats,
      },
      "telemetry stats",
    ),
  60_000,
);

async function shutdown(signal: string) {
  logger.info({ signal }, "telemetry worker stopping");
  clearInterval(statsTimer);
  await worker.stop();
  await alertEngine.stop();
  await delivery?.stop();
  await exports?.stop();
  await maintenance?.stop();
  await dispatcher?.stop();
  metricsServer?.close();
  await closeRedis(redis);
  await db.destroy();
  process.exit(0);
}
process.once("SIGTERM", () => void shutdown("SIGTERM"));
process.once("SIGINT", () => void shutdown("SIGINT"));
