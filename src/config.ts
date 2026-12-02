import { readFileSync } from "node:fs";
import { hostname } from "node:os";

export interface AuthConfig {
  /** HS256 secret for access JWTs; at least 32 characters. */
  jwtAccessSecret: string;
  jwtIssuer: string;
  accessTokenTtlSeconds: number;
  /** Staff (tenant password login, platform) refresh-token lifetime. */
  refreshTokenTtlSeconds: number;
  /** Parent (OTP login) refresh-token lifetime. */
  parentRefreshTokenTtlSeconds: number;
  /** A refresh token reused this soon after its rotation is refused without revoking its family (two tabs refreshing at once). */
  refreshReuseGraceSeconds: number;
  /** `Secure` flag on the refresh cookie; true unless explicitly disabled for plain-http local dev. */
  cookieSecure: boolean;
  otpTtlSeconds: number;
  otpMaxAttempts: number;
  resetTokenTtlSeconds: number;
  inviteTtlSeconds: number;
}

export interface Config {
  port: number;
  databaseUrl: string;
  logLevel: string;
  /** Browser origins allowed to call the API cross-origin (CORS); empty means none. */
  corsOrigins: string[];
  /** Express `trust proxy` setting: hop count behind a load balancer, so req.ip is the client. */
  trustProxy: number;
  /** Frontend origin used to build reset and invite links. */
  appBaseUrl: string;
  /** core/sms provider; only `log` exists so far. */
  smsProvider: string;
  /** core/mail provider; only `log` exists so far. */
  mailProvider: string;
  /**
   * core/push: `auto` (default) sends web registrations through Web Push
   * when VAPID keys are set and android/ios through FCM when a service
   * account is set, logging the rest; `log` logs every push.
   */
  pushProvider: string;
  /** Web Push (VAPID) and FCM credentials; secrets, never logged. */
  push: PushConfig;
  /**
   * HMAC-SHA256 secret of the SMS provider's delivery-status webhook. Null
   * when unset: the webhook then refuses every call (fails closed).
   */
  smsWebhookSecret: string | null;
  /** Alert engine background jobs (worker.ts). */
  alerts: AlertsConfig;
  /** Notification delivery worker (worker.ts). */
  notifications: NotificationsConfig;
  /**
   * Base URL of the GPS gateway's admin HTTP server (health, metrics,
   * sessions, events), reached only by the backend's platform proxy — never
   * by the browser. Null when unset: the gateway screens say so.
   */
  gatewayAdminUrl: string | null;
  /**
   * Bearer token for the gateway admin HTTP; must equal the gateway's
   * ADMIN_TOKEN. Null when unset: the gateway then answers 401 to everything
   * except /health, which the proxy reports as unavailable.
   */
  gatewayAdminToken: string | null;
  /** Address search for site map pins (`GET /api/sites/geocode`). */
  geocoder: GeocoderConfig;
  /** In-process trip job (generation, missed/auto-end); server.ts starts it. */
  tripScheduler: { enabled: boolean; intervalSeconds: number };
  /** Valkey/Redis: gateway streams, device directory keys, realtime fan-out. */
  redis: RedisConfig;
  /** The telemetry worker (src/worker.ts); the API only reads `liveOfflineSeconds`. */
  telemetry: TelemetryConfig;
  /** core/storage: uploaded files and report exports. */
  storage: StorageConfig;
  /** Report previews and the export worker. */
  reports: ReportsConfig;
  /** Retention / cleanup jobs (worker, one instance at a time). */
  maintenance: MaintenanceConfig;
  /** Domain-event dispatcher (worker). */
  domainEvents: DomainEventsConfig;
  /** Prometheus endpoints: API `/metrics`, worker `WORKER_METRICS_PORT`. */
  metrics: MetricsConfig;
  auth: AuthConfig;
}

export interface VapidConfig {
  /** URL-safe base64 P-256 public key; served to browsers by GET /api/notifications/push-config. */
  publicKey: string;
  privateKey: string;
  /** `mailto:` or `https:` contact the push services may use. */
  subject: string;
}

export interface FcmServiceAccount {
  clientEmail: string;
  /** PEM private key of the service account (RS256). */
  privateKey: string;
  /** OAuth2 token endpoint of the account. */
  tokenUri: string;
}

export interface FcmConfig {
  projectId: string;
  serviceAccount: FcmServiceAccount;
}

export interface PushConfig {
  /** Null when VAPID_* are unset: web registrations are only logged. */
  vapid: VapidConfig | null;
  /** Null when no service account is set: android/ios pushes are only logged. */
  fcm: FcmConfig | null;
}

export interface DomainEventsConfig {
  /** Run the dispatcher in this worker. */
  enabled: boolean;
  intervalMs: number;
  /** Events fanned out and deliveries claimed per poll. */
  batchSize: number;
  /** Attempts before a delivery is DEAD. */
  maxAttempts: number;
}

export interface MetricsConfig {
  /** Serve GET /metrics on the API port. */
  enabled: boolean;
  /** Bearer token both endpoints require; null = open (keep them on a private network). */
  token: string | null;
  /** Worker metrics port; 0 = off. */
  workerPort: number;
  /** Interface the worker metrics server binds to. */
  workerHost: string;
}

export interface StorageConfig {
  /** Only `local` (a directory on disk) exists; S3 is deferred. */
  provider: "local";
  /** Root directory of the local provider (created on first write). */
  localDir: string;
  /** Largest accepted upload; enforced while streaming. */
  uploadMaxBytes: number;
}

export interface ReportsConfig {
  /** Run the export loop in this worker. */
  exportEnabled: boolean;
  exportIntervalMs: number;
  /** An export with more rows fails with report.exportTooManyRows. */
  exportMaxRows: number;
  /** Days a finished export can be downloaded before the file is deleted. */
  exportRetentionDays: number;
}

export interface MaintenanceConfig {
  enabled: boolean;
  intervalSeconds: number;
  /** Inbox rows (and finished outbox rows) older than this are deleted. */
  notificationRetentionDays: number;
  /** Delivered domain events older than this are deleted (DEAD ones are kept). */
  domainEventRetentionDays: number;
  /** Monthly `positions` partitions older than this many months are dropped; 0 = never. */
  positionsRetentionMonths: number;
}

export interface RedisConfig {
  /** redis://[:password@]host:port[/db] */
  url: string;
  /** Prefix of every key and pub/sub channel the backend uses; must match the gateway's REDIS_KEY_PREFIX (`bustrack:`). */
  keyPrefix: string;
}

export interface TelemetryConfig {
  /** Gateway stream names (unprefixed, as the gateway writes them). */
  streams: { positions: string; status: string; alarms: string; lbs: string };
  /** Consumer group name shared by every worker replica. */
  group: string;
  /** Unique per replica; defaults to host + pid. */
  consumer: string;
  /** Messages read per XREADGROUP call. */
  batchSize: number;
  /** A message pending this long (crash, failed write) is claimed again. */
  reclaimIdleMs: number;
  /** After this many deliveries a message moves to `<stream>.dead`. */
  maxDeliveries: number;
  /** A device time this far ahead of the gateway's clock is replaced by the gateway time (flagged). */
  maxFutureSkewSeconds: number;
  /** Fixes older than this (vs now) are not stored at all (bad clocks, ancient backlog). */
  maxPastAgeDays: number;
  /** A fix older than this when processed is backlog: stored and applied to live state, but not pushed to sockets. */
  liveMaxAgeSeconds: number;
  /** A device silent this long is shown OFFLINE (read time and the worker's sweep). */
  liveOfflineSeconds: number;
  /** A GPS fix younger than this always beats an LBS estimate. */
  lbsGpsFreshSeconds: number;
  /** Minimum gap between two realtime position pushes per vehicle (state changes always go out). */
  publishThrottleMs: number;
  /** Rebuild the Valkey device directory from Postgres when the worker starts. */
  directorySyncOnStart: boolean;
}

export interface AlertsConfig {
  /** How often the offline sweep and the unprocessed-alarm catch-up run (one instance at a time). */
  sweepIntervalSeconds: number;
  /** A device silent longer than this when first seen silent raises no offline alert (long-dead trackers). */
  offlineMaxAgeHours: number;
}

export interface NotificationsConfig {
  /** Run the outbox delivery loop in the worker. */
  deliveryEnabled: boolean;
  /** Poll interval of the outbox. */
  deliveryIntervalMs: number;
  /** Deliveries claimed per poll. */
  deliveryBatchSize: number;
  /** Attempts before a delivery is FAILED. */
  deliveryMaxAttempts: number;
}

export interface GeocoderConfig {
  /** `nominatim` (OpenStreetMap) or `off` (search answers 503 site.geocoderUnavailable). */
  provider: "nominatim" | "off";
  /** Nominatim base URL; self-host for real volume (the public one allows 1 request/second). */
  url: string;
  /** Sent as User-Agent, as Nominatim's usage policy requires: an app name, never personal data. */
  userAgent: string;
}

const MIN_SECRET_LENGTH = 32;
const SMS_PROVIDERS = ["log"];
const MAIL_PROVIDERS = ["log"];
const PUSH_PROVIDERS = ["auto", "log"];

function positiveInt(
  env: NodeJS.ProcessEnv,
  name: string,
  fallback: number,
): number {
  const raw = env[name];
  if (raw === undefined || raw === "") {
    return fallback;
  }
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`Invalid ${name}: ${raw}`);
  }
  return value;
}

function nonNegativeInt(
  env: NodeJS.ProcessEnv,
  name: string,
  fallback: number,
): number {
  const raw = env[name];
  if (raw === undefined || raw === "") {
    return fallback;
  }
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`Invalid ${name}: ${raw}`);
  }
  return value;
}

function bool(env: NodeJS.ProcessEnv, name: string, fallback: boolean) {
  const raw = env[name];
  if (raw === undefined || raw === "") {
    return fallback;
  }
  if (raw !== "true" && raw !== "false") {
    throw new Error(`Invalid ${name}: ${raw} (expected true or false)`);
  }
  return raw === "true";
}

function oneOf(
  env: NodeJS.ProcessEnv,
  name: string,
  allowed: string[],
  fallback: string,
): string {
  const value = env[name] || fallback;
  if (!allowed.includes(value)) {
    throw new Error(
      `Invalid ${name}: ${value} (expected one of ${allowed.join(", ")})`,
    );
  }
  return value;
}

function loadVapid(env: NodeJS.ProcessEnv): VapidConfig | null {
  const publicKey = env.VAPID_PUBLIC_KEY?.trim() || "";
  const privateKey = env.VAPID_PRIVATE_KEY?.trim() || "";
  const subject = env.VAPID_SUBJECT?.trim() || "";
  if (!publicKey && !privateKey && !subject) return null;
  if (!publicKey || !privateKey || !subject) {
    throw new Error(
      "VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT must be set together",
    );
  }
  if (!/^(mailto:|https:)/.test(subject)) {
    throw new Error("Invalid VAPID_SUBJECT (expected mailto: or https:)");
  }
  const base64url = /^[A-Za-z0-9_-]+$/;
  if (!base64url.test(publicKey) || !base64url.test(privateKey)) {
    // Never echo the values: they are keys.
    throw new Error("Invalid VAPID keys (expected URL-safe base64)");
  }
  return { publicKey, privateKey, subject };
}

function loadFcm(env: NodeJS.ProcessEnv): FcmConfig | null {
  const inline = env.FCM_SERVICE_ACCOUNT_JSON?.trim() || "";
  const file = env.FCM_SERVICE_ACCOUNT_FILE?.trim() || "";
  const projectIdEnv = env.FCM_PROJECT_ID?.trim() || "";
  if (!inline && !file) {
    if (projectIdEnv) {
      throw new Error(
        "FCM_PROJECT_ID needs FCM_SERVICE_ACCOUNT_JSON or FCM_SERVICE_ACCOUNT_FILE",
      );
    }
    return null;
  }
  if (inline && file) {
    throw new Error(
      "Set only one of FCM_SERVICE_ACCOUNT_JSON and FCM_SERVICE_ACCOUNT_FILE",
    );
  }
  let raw: string;
  try {
    raw = inline || readFileSync(file, "utf8");
  } catch {
    throw new Error("FCM_SERVICE_ACCOUNT_FILE cannot be read");
  }
  let account: Record<string, unknown>;
  try {
    account = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    // Never echo the content: it holds a private key.
    throw new Error("Invalid FCM service account (not JSON)");
  }
  const text = (key: string) =>
    typeof account[key] === "string" ? (account[key] as string).trim() : "";
  const clientEmail = text("client_email");
  const privateKey = text("private_key");
  const projectId = projectIdEnv || text("project_id");
  const tokenUri = text("token_uri") || "https://oauth2.googleapis.com/token";
  if (!clientEmail || !privateKey || !projectId) {
    throw new Error(
      "Invalid FCM service account (needs client_email, private_key and a project id)",
    );
  }
  try {
    if (new URL(tokenUri).protocol !== "https:") throw new Error();
  } catch {
    throw new Error("Invalid FCM service account token_uri");
  }
  return {
    projectId,
    serviceAccount: { clientEmail, privateKey, tokenUri },
  };
}

/** Reads and validates the environment once. Throws on a missing or invalid required value. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const port = Number(env.PORT ?? 4000);
  if (!Number.isInteger(port) || port <= 0) {
    throw new Error(`Invalid PORT: ${env.PORT}`);
  }

  const databaseUrl = env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("Missing DATABASE_URL");
  }

  const jwtAccessSecret = env.JWT_ACCESS_SECRET;
  if (!jwtAccessSecret) {
    throw new Error("Missing JWT_ACCESS_SECRET");
  }
  if (jwtAccessSecret.length < MIN_SECRET_LENGTH) {
    throw new Error(
      `JWT_ACCESS_SECRET must be at least ${MIN_SECRET_LENGTH} characters`,
    );
  }

  const accessTokenTtlSeconds = positiveInt(
    env,
    "ACCESS_TOKEN_TTL_SECONDS",
    15 * 60,
  );
  const refreshTokenTtlSeconds = positiveInt(
    env,
    "REFRESH_TOKEN_TTL_SECONDS",
    7 * 24 * 60 * 60,
  );
  if (refreshTokenTtlSeconds <= accessTokenTtlSeconds) {
    throw new Error(
      "REFRESH_TOKEN_TTL_SECONDS must be longer than ACCESS_TOKEN_TTL_SECONDS",
    );
  }

  const appBaseUrl = env.APP_BASE_URL ?? "http://localhost:3000";
  try {
    new URL(appBaseUrl);
  } catch {
    throw new Error(`Invalid APP_BASE_URL: ${appBaseUrl}`);
  }

  const gatewayAdminUrl = env.GATEWAY_ADMIN_URL?.trim() || null;
  if (gatewayAdminUrl) {
    let parsed: URL;
    try {
      parsed = new URL(gatewayAdminUrl);
    } catch {
      throw new Error(`Invalid GATEWAY_ADMIN_URL: ${gatewayAdminUrl}`);
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new Error(`Invalid GATEWAY_ADMIN_URL: ${gatewayAdminUrl}`);
    }
  }

  const geocoderUrl = (
    env.GEOCODER_URL?.trim() || "https://nominatim.openstreetmap.org"
  ).replace(/\/+$/, "");
  try {
    new URL(geocoderUrl);
  } catch {
    throw new Error(`Invalid GEOCODER_URL: ${geocoderUrl}`);
  }

  const redisUrl = env.REDIS_URL?.trim() || "redis://localhost:6379";
  try {
    const parsed = new URL(redisUrl);
    if (parsed.protocol !== "redis:" && parsed.protocol !== "rediss:") {
      throw new Error();
    }
  } catch {
    throw new Error("Invalid REDIS_URL (expected redis://host:port[/db])");
  }

  return {
    port,
    databaseUrl,
    logLevel: env.LOG_LEVEL ?? "info",
    corsOrigins: (env.CORS_ORIGINS ?? "")
      .split(",")
      .map((origin) => origin.trim())
      .filter(Boolean),
    trustProxy: nonNegativeInt(env, "TRUST_PROXY", 0),
    appBaseUrl: appBaseUrl.replace(/\/+$/, ""),
    smsProvider: oneOf(env, "SMS_PROVIDER", SMS_PROVIDERS, "log"),
    mailProvider: oneOf(env, "MAIL_PROVIDER", MAIL_PROVIDERS, "log"),
    pushProvider: oneOf(env, "PUSH_PROVIDER", PUSH_PROVIDERS, "auto"),
    push: { vapid: loadVapid(env), fcm: loadFcm(env) },
    smsWebhookSecret: env.SMS_WEBHOOK_SECRET?.trim() || null,
    alerts: {
      sweepIntervalSeconds: Math.max(
        10,
        positiveInt(env, "ALERT_SWEEP_INTERVAL_SECONDS", 30),
      ),
      offlineMaxAgeHours: positiveInt(env, "ALERT_OFFLINE_MAX_AGE_HOURS", 24),
    },
    notifications: {
      deliveryEnabled: bool(env, "NOTIFICATION_DELIVERY_ENABLED", true),
      deliveryIntervalMs: Math.max(
        200,
        positiveInt(env, "NOTIFICATION_DELIVERY_INTERVAL_MS", 2000),
      ),
      deliveryBatchSize: positiveInt(env, "NOTIFICATION_DELIVERY_BATCH", 50),
      deliveryMaxAttempts: positiveInt(
        env,
        "NOTIFICATION_DELIVERY_MAX_ATTEMPTS",
        5,
      ),
    },
    gatewayAdminUrl: gatewayAdminUrl?.replace(/\/+$/, "") ?? null,
    gatewayAdminToken: env.GATEWAY_ADMIN_TOKEN?.trim() || null,
    geocoder: {
      provider: oneOf(
        env,
        "GEOCODER_PROVIDER",
        ["nominatim", "off"],
        "nominatim",
      ) as "nominatim" | "off",
      url: geocoderUrl,
      userAgent:
        env.GEOCODER_USER_AGENT?.trim() || "BusTrack/0.1 (site geocoding)",
    },
    tripScheduler: {
      enabled: bool(env, "TRIP_SCHEDULER_ENABLED", true),
      intervalSeconds: Math.max(
        30,
        positiveInt(env, "TRIP_SCHEDULER_INTERVAL_SECONDS", 300),
      ),
    },
    redis: {
      url: redisUrl,
      keyPrefix: env.REDIS_KEY_PREFIX ?? "bustrack:",
    },
    telemetry: {
      streams: {
        positions: env.TELEMETRY_STREAM_POSITIONS || "gps.position.v1",
        status: env.TELEMETRY_STREAM_STATUS || "gps.status.v1",
        alarms: env.TELEMETRY_STREAM_ALARMS || "gps.alarm.v1",
        lbs: env.TELEMETRY_STREAM_LBS || "gps.lbs.v1",
      },
      group: env.TELEMETRY_GROUP || "telemetry",
      consumer: env.TELEMETRY_CONSUMER || `${hostname()}-${process.pid}`,
      batchSize: positiveInt(env, "TELEMETRY_BATCH_SIZE", 200),
      reclaimIdleMs: positiveInt(env, "TELEMETRY_RECLAIM_IDLE_MS", 60_000),
      maxDeliveries: positiveInt(env, "TELEMETRY_MAX_DELIVERIES", 5),
      maxFutureSkewSeconds: positiveInt(
        env,
        "TELEMETRY_MAX_FUTURE_SKEW_SECONDS",
        300,
      ),
      maxPastAgeDays: positiveInt(env, "TELEMETRY_MAX_PAST_AGE_DAYS", 90),
      liveMaxAgeSeconds: positiveInt(
        env,
        "TELEMETRY_LIVE_MAX_AGE_SECONDS",
        120,
      ),
      liveOfflineSeconds: positiveInt(env, "LIVE_OFFLINE_SECONDS", 300),
      lbsGpsFreshSeconds: positiveInt(
        env,
        "TELEMETRY_LBS_GPS_FRESH_SECONDS",
        300,
      ),
      publishThrottleMs: nonNegativeInt(
        env,
        "TELEMETRY_PUBLISH_THROTTLE_MS",
        2000,
      ),
      directorySyncOnStart: bool(env, "DIRECTORY_SYNC_ON_START", true),
    },
    storage: {
      provider: oneOf(env, "STORAGE_PROVIDER", ["local"], "local") as "local",
      localDir: env.STORAGE_LOCAL_DIR?.trim() || "storage",
      uploadMaxBytes: positiveInt(
        env,
        "FILE_UPLOAD_MAX_BYTES",
        5 * 1024 * 1024,
      ),
    },
    reports: {
      exportEnabled: bool(env, "REPORT_EXPORT_ENABLED", true),
      exportIntervalMs: Math.max(
        200,
        positiveInt(env, "REPORT_EXPORT_INTERVAL_MS", 2000),
      ),
      exportMaxRows: positiveInt(env, "REPORT_EXPORT_MAX_ROWS", 100_000),
      exportRetentionDays: positiveInt(env, "REPORT_EXPORT_RETENTION_DAYS", 7),
    },
    maintenance: {
      enabled: bool(env, "MAINTENANCE_ENABLED", true),
      intervalSeconds: Math.max(
        60,
        positiveInt(env, "MAINTENANCE_INTERVAL_SECONDS", 3600),
      ),
      notificationRetentionDays: positiveInt(
        env,
        "NOTIFICATION_RETENTION_DAYS",
        90,
      ),
      domainEventRetentionDays: positiveInt(
        env,
        "DOMAIN_EVENTS_RETENTION_DAYS",
        7,
      ),
      positionsRetentionMonths: nonNegativeInt(
        env,
        "POSITIONS_RETENTION_MONTHS",
        12,
      ),
    },
    domainEvents: {
      enabled: bool(env, "DOMAIN_EVENTS_ENABLED", true),
      intervalMs: Math.max(
        200,
        positiveInt(env, "DOMAIN_EVENTS_INTERVAL_MS", 1000),
      ),
      batchSize: positiveInt(env, "DOMAIN_EVENTS_BATCH", 100),
      maxAttempts: positiveInt(env, "DOMAIN_EVENTS_MAX_ATTEMPTS", 8),
    },
    metrics: {
      enabled: bool(env, "METRICS_ENABLED", true),
      token: env.METRICS_TOKEN?.trim() || null,
      workerPort: nonNegativeInt(env, "WORKER_METRICS_PORT", 9464),
      workerHost: env.WORKER_METRICS_HOST?.trim() || "0.0.0.0",
    },
    auth: {
      jwtAccessSecret,
      jwtIssuer: env.JWT_ISSUER || "gps-backend",
      accessTokenTtlSeconds,
      refreshTokenTtlSeconds,
      parentRefreshTokenTtlSeconds: positiveInt(
        env,
        "PARENT_REFRESH_TOKEN_TTL_SECONDS",
        30 * 24 * 60 * 60,
      ),
      refreshReuseGraceSeconds: nonNegativeInt(
        env,
        "REFRESH_REUSE_GRACE_SECONDS",
        10,
      ),
      cookieSecure: bool(env, "COOKIE_SECURE", true),
      otpTtlSeconds: positiveInt(env, "OTP_TTL_SECONDS", 5 * 60),
      otpMaxAttempts: positiveInt(env, "OTP_MAX_ATTEMPTS", 3),
      resetTokenTtlSeconds: positiveInt(
        env,
        "RESET_TOKEN_TTL_SECONDS",
        60 * 60,
      ),
      inviteTtlSeconds: positiveInt(
        env,
        "INVITE_TTL_SECONDS",
        7 * 24 * 60 * 60,
      ),
    },
  };
}

let instance: Config | undefined;

/** Lazily-created shared config. Call `setConfig` in tests to inject a test config. */
export function getConfig(): Config {
  if (!instance) {
    instance = loadConfig();
  }
  return instance;
}

export function setConfig(config: Config): void {
  instance = config;
}

export function resetConfig(): void {
  instance = undefined;
}
