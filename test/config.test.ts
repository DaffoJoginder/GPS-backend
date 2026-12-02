import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";

const SECRET = "x".repeat(32);
const base = { DATABASE_URL: "postgres://x", JWT_ACCESS_SECRET: SECRET };

describe("loadConfig", () => {
  it("applies defaults and splits CORS origins", () => {
    const config = loadConfig({
      ...base,
      CORS_ORIGINS: " http://a.test , ,http://b.test",
    });

    expect(config).toEqual({
      port: 4000,
      databaseUrl: "postgres://x",
      logLevel: "info",
      corsOrigins: ["http://a.test", "http://b.test"],
      trustProxy: 0,
      tripScheduler: { enabled: true, intervalSeconds: 300 },
      appBaseUrl: "http://localhost:3000",
      smsProvider: "log",
      mailProvider: "log",
      pushProvider: "auto",
      push: { vapid: null, fcm: null },
      smsWebhookSecret: null,
      alerts: { sweepIntervalSeconds: 30, offlineMaxAgeHours: 24 },
      notifications: {
        deliveryEnabled: true,
        deliveryIntervalMs: 2000,
        deliveryBatchSize: 50,
        deliveryMaxAttempts: 5,
      },
      gatewayAdminUrl: null,
      gatewayAdminToken: null,
      geocoder: {
        provider: "nominatim",
        url: "https://nominatim.openstreetmap.org",
        userAgent: "BusTrack/0.1 (site geocoding)",
      },
      redis: { url: "redis://localhost:6379", keyPrefix: "bustrack:" },
      telemetry: {
        streams: {
          positions: "gps.position.v1",
          status: "gps.status.v1",
          alarms: "gps.alarm.v1",
          lbs: "gps.lbs.v1",
        },
        group: "telemetry",
        consumer: expect.any(String),
        batchSize: 200,
        reclaimIdleMs: 60_000,
        maxDeliveries: 5,
        maxFutureSkewSeconds: 300,
        maxPastAgeDays: 90,
        liveMaxAgeSeconds: 120,
        liveOfflineSeconds: 300,
        lbsGpsFreshSeconds: 300,
        publishThrottleMs: 2000,
        directorySyncOnStart: true,
      },
      storage: {
        provider: "local",
        localDir: "storage",
        uploadMaxBytes: 5 * 1024 * 1024,
      },
      reports: {
        exportEnabled: true,
        exportIntervalMs: 2000,
        exportMaxRows: 100_000,
        exportRetentionDays: 7,
      },
      maintenance: {
        enabled: true,
        intervalSeconds: 3600,
        notificationRetentionDays: 90,
        domainEventRetentionDays: 7,
        positionsRetentionMonths: 12,
      },
      domainEvents: {
        enabled: true,
        intervalMs: 1000,
        batchSize: 100,
        maxAttempts: 8,
      },
      metrics: {
        enabled: true,
        token: null,
        workerPort: 9464,
        workerHost: "0.0.0.0",
      },
      auth: {
        jwtAccessSecret: SECRET,
        jwtIssuer: "gps-backend",
        accessTokenTtlSeconds: 900,
        refreshTokenTtlSeconds: 604_800,
        parentRefreshTokenTtlSeconds: 2_592_000,
        refreshReuseGraceSeconds: 10,
        cookieSecure: true,
        otpTtlSeconds: 300,
        otpMaxAttempts: 3,
        resetTokenTtlSeconds: 3600,
        inviteTtlSeconds: 604_800,
      },
    });
  });

  it("rejects a missing DATABASE_URL", () => {
    expect(() => loadConfig({ JWT_ACCESS_SECRET: SECRET })).toThrow(
      "Missing DATABASE_URL",
    );
  });

  it("rejects a REDIS_URL that isn't redis://", () => {
    expect(() => loadConfig({ ...base, REDIS_URL: "http://x" })).toThrow(
      "Invalid REDIS_URL",
    );
  });

  it("rejects an invalid PORT", () => {
    expect(() => loadConfig({ ...base, PORT: "abc" })).toThrow("Invalid PORT");
  });

  it("requires a JWT secret of at least 32 characters", () => {
    expect(() => loadConfig({ DATABASE_URL: "postgres://x" })).toThrow(
      "Missing JWT_ACCESS_SECRET",
    );
    expect(() => loadConfig({ ...base, JWT_ACCESS_SECRET: "short" })).toThrow(
      "at least 32 characters",
    );
  });

  it("rejects non-positive TTLs and a refresh TTL not longer than the access TTL", () => {
    expect(() =>
      loadConfig({ ...base, ACCESS_TOKEN_TTL_SECONDS: "0" }),
    ).toThrow("Invalid ACCESS_TOKEN_TTL_SECONDS");
    expect(() =>
      loadConfig({
        ...base,
        ACCESS_TOKEN_TTL_SECONDS: "600",
        REFRESH_TOKEN_TTL_SECONDS: "600",
      }),
    ).toThrow("must be longer");
  });

  it("rejects unknown providers and malformed booleans and URLs", () => {
    expect(() => loadConfig({ ...base, SMS_PROVIDER: "twilio" })).toThrow(
      "Invalid SMS_PROVIDER",
    );
    expect(() => loadConfig({ ...base, MAIL_PROVIDER: "ses" })).toThrow(
      "Invalid MAIL_PROVIDER",
    );
    expect(() => loadConfig({ ...base, COOKIE_SECURE: "yes" })).toThrow(
      "Invalid COOKIE_SECURE",
    );
    expect(() => loadConfig({ ...base, APP_BASE_URL: "not a url" })).toThrow(
      "Invalid APP_BASE_URL",
    );
    expect(() =>
      loadConfig({ ...base, GATEWAY_ADMIN_URL: "ftp://gw.test" }),
    ).toThrow("Invalid GATEWAY_ADMIN_URL");
  });

  it("reads an optional gateway admin URL without its trailing slash", () => {
    expect(
      loadConfig({ ...base, GATEWAY_ADMIN_URL: "http://gw.internal:5025/" })
        .gatewayAdminUrl,
    ).toBe("http://gw.internal:5025");
  });

  it("reads the geocoder settings and rejects an unknown provider", () => {
    expect(
      loadConfig({
        ...base,
        GEOCODER_PROVIDER: "off",
        GEOCODER_URL: "http://geo.internal/",
        GEOCODER_USER_AGENT: "Fleet/2",
      }).geocoder,
    ).toEqual({
      provider: "off",
      url: "http://geo.internal",
      userAgent: "Fleet/2",
    });
    expect(() => loadConfig({ ...base, GEOCODER_PROVIDER: "google" })).toThrow(
      "Invalid GEOCODER_PROVIDER",
    );
  });

  it("reads the domain-event, metrics and retention settings", () => {
    const config = loadConfig({
      ...base,
      DOMAIN_EVENTS_ENABLED: "false",
      DOMAIN_EVENTS_INTERVAL_MS: "50",
      DOMAIN_EVENTS_BATCH: "20",
      DOMAIN_EVENTS_MAX_ATTEMPTS: "3",
      DOMAIN_EVENTS_RETENTION_DAYS: "30",
      POSITIONS_RETENTION_MONTHS: "0",
      METRICS_TOKEN: " s3cret ",
      WORKER_METRICS_PORT: "0",
      WORKER_METRICS_HOST: "127.0.0.1",
    });
    expect(config.domainEvents).toEqual({
      enabled: false,
      intervalMs: 200,
      batchSize: 20,
      maxAttempts: 3,
    });
    expect(config.maintenance).toMatchObject({
      domainEventRetentionDays: 30,
      positionsRetentionMonths: 0,
    });
    expect(config.metrics).toEqual({
      enabled: true,
      token: "s3cret",
      workerPort: 0,
      workerHost: "127.0.0.1",
    });
    expect(() =>
      loadConfig({ ...base, POSITIONS_RETENTION_MONTHS: "-1" }),
    ).toThrow("Invalid POSITIONS_RETENTION_MONTHS");
  });

  it("reads Web Push (VAPID) keys together and never echoes them in errors", () => {
    const vapid = {
      VAPID_PUBLIC_KEY: "BPub_key-1",
      VAPID_PRIVATE_KEY: "secret_Priv-1",
      VAPID_SUBJECT: "mailto:ops@example.test",
    };
    expect(loadConfig({ ...base, ...vapid }).push.vapid).toEqual({
      publicKey: "BPub_key-1",
      privateKey: "secret_Priv-1",
      subject: "mailto:ops@example.test",
    });
    expect(() =>
      loadConfig({ ...base, VAPID_PUBLIC_KEY: "BPub_key-1" }),
    ).toThrow("must be set together");
    expect(() =>
      loadConfig({ ...base, ...vapid, VAPID_SUBJECT: "ops@example.test" }),
    ).toThrow("Invalid VAPID_SUBJECT");
    let message = "";
    try {
      loadConfig({ ...base, ...vapid, VAPID_PRIVATE_KEY: "secret Priv+1" });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain("Invalid VAPID keys");
    expect(message).not.toContain("secret");
    expect(() => loadConfig({ ...base, PUSH_PROVIDER: "fcm" })).toThrow(
      "Invalid PUSH_PROVIDER",
    );
  });

  it("reads the FCM service account inline (project id from it or FCM_PROJECT_ID)", () => {
    const account = JSON.stringify({
      project_id: "from-account",
      client_email: "push@x.iam.gserviceaccount.com",
      private_key:
        "-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----\n",
    });
    const fcm = loadConfig({ ...base, FCM_SERVICE_ACCOUNT_JSON: account }).push
      .fcm;
    expect(fcm).toMatchObject({
      projectId: "from-account",
      serviceAccount: {
        clientEmail: "push@x.iam.gserviceaccount.com",
        tokenUri: "https://oauth2.googleapis.com/token",
      },
    });
    expect(
      loadConfig({
        ...base,
        FCM_SERVICE_ACCOUNT_JSON: account,
        FCM_PROJECT_ID: "override",
      }).push.fcm?.projectId,
    ).toBe("override");
    expect(() =>
      loadConfig({ ...base, FCM_SERVICE_ACCOUNT_JSON: "{not json" }),
    ).toThrow("not JSON");
    expect(() => loadConfig({ ...base, FCM_PROJECT_ID: "p" })).toThrow(
      "FCM_PROJECT_ID needs",
    );
    expect(() =>
      loadConfig({ ...base, FCM_SERVICE_ACCOUNT_FILE: "/nonexistent.json" }),
    ).toThrow("cannot be read");
  });
});
