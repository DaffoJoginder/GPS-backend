export interface AppConfig {
  env: string;
  port: number;
  apiPrefix: string;
  cookieDomain: string;
  corsOrigins: string[];
}

export default () => ({
  app: {
    env: process.env.NODE_ENV ?? 'development',
    port: parseInt(process.env.PORT ?? '4000', 10),
    apiPrefix: process.env.API_PREFIX ?? 'api/v1',
    cookieDomain: process.env.COOKIE_DOMAIN ?? '.localhost',
    corsOrigins: (process.env.CORS_ORIGINS ?? 'http://localhost:3000').split(',').map((o) => o.trim()),
  },
  database: {
    host: process.env.DB_HOST ?? 'localhost',
    port: parseInt(process.env.DB_PORT ?? '5432', 10),
    username: process.env.DB_USER ?? 'bustrack',
    password: process.env.DB_PASSWORD ?? 'bustrack',
    name: process.env.DB_NAME ?? 'bus_tracking',
    ssl: process.env.DB_SSL === 'true',
    logging: process.env.DB_LOGGING === 'true',
  },
  redis: {
    host: process.env.REDIS_HOST ?? 'localhost',
    port: parseInt(process.env.REDIS_PORT ?? '6379', 10),
    password: process.env.REDIS_PASSWORD || undefined,
    keyPrefix: process.env.REDIS_KEY_PREFIX ?? 'bustrack:',
    /** Approximate cap on the `events.bus` stream (XADD MAXLEN ~). 0 disables trimming. */
    eventBusMaxLen: parseInt(process.env.EVENT_BUS_STREAM_MAXLEN ?? '100000', 10),
  },
  /**
   * Cell-tower / Wi-Fi geolocation for packets without GPS (Unwired Labs LocationAPI).
   * Without a token, scans are received but not located.
   */
  lbs: {
    unwiredLabsToken: process.env.UNWIRED_LABS_TOKEN || undefined,
    /** Region host: us1 or eu1 (https://<region>.unwiredlabs.com/v2/process). */
    unwiredLabsRegion: process.env.UNWIRED_LABS_REGION ?? 'eu1',
    /** At most one lookup per vehicle in this many seconds. */
    minIntervalSeconds: parseInt(process.env.LBS_MIN_INTERVAL_S ?? '120', 10),
    /** Skip lookups while the vehicle has a GPS fix newer than this. */
    gpsFreshSeconds: parseInt(process.env.LBS_GPS_FRESH_S ?? '300', 10),
  },
  jwt: {
    accessSecret: process.env.JWT_ACCESS_SECRET ?? 'dev-access-secret-change-me',
    refreshSecret: process.env.JWT_REFRESH_SECRET ?? 'dev-refresh-secret-change-me',
    issuer: process.env.JWT_ISSUER ?? 'gps-tracking',
  },
  sms: {
    provider: process.env.SMS_PROVIDER ?? 'console',
    apiKey: process.env.SMS_API_KEY ?? '',
    senderId: process.env.SMS_SENDER_ID ?? 'BUSTRK',
  },
  mail: {
    provider: process.env.MAIL_PROVIDER ?? 'console',
    from: process.env.MAIL_FROM ?? 'no-reply@yourapp.com',
    apiKey: process.env.MAIL_API_KEY ?? '',
  },
  seedDemo: process.env.SEED_DEMO === 'true',
  platform: {
    cancellationRetentionDays: parseInt(process.env.ORG_CANCELLATION_RETENTION_DAYS ?? '90', 10),
  },
  platformSuperadmin: {
    name: process.env.PLATFORM_SUPERADMIN_NAME ?? 'SuperAdmin',
    email: process.env.PLATFORM_SUPERADMIN_EMAIL ?? '',
    password: process.env.PLATFORM_SUPERADMIN_PASSWORD ?? '',
  },
});
