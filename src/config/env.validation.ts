import Joi from 'joi';

/** Fail fast at boot rather than at the first request. */
export const envValidationSchema = Joi.object({
  NODE_ENV: Joi.string().valid('development', 'test', 'staging', 'production').default('development'),
  PORT: Joi.number().default(4000),
  API_PREFIX: Joi.string().default('api/v1'),
  COOKIE_DOMAIN: Joi.string().default('.localhost'),
  CORS_ORIGINS: Joi.string().default('http://localhost:3000'),

  DB_HOST: Joi.string().default('localhost'),
  DB_PORT: Joi.number().default(5432),
  DB_USER: Joi.string().required(),
  DB_PASSWORD: Joi.string().required(),
  DB_NAME: Joi.string().required(),
  DB_SSL: Joi.boolean().default(false),
  DB_LOGGING: Joi.boolean().default(false),

  REDIS_HOST: Joi.string().default('localhost'),
  REDIS_PORT: Joi.number().default(6379),
  REDIS_PASSWORD: Joi.string().allow('').optional(),
  REDIS_KEY_PREFIX: Joi.string().default('bustrack:'),
  EVENT_BUS_STREAM_MAXLEN: Joi.number().integer().min(0).default(100000),
  UNWIRED_LABS_TOKEN: Joi.string().allow('').optional(),
  UNWIRED_LABS_REGION: Joi.string().valid('us1', 'eu1').default('eu1'),
  LBS_MIN_INTERVAL_S: Joi.number().integer().min(0).default(120),
  LBS_GPS_FRESH_S: Joi.number().integer().min(0).default(300),

  JWT_ACCESS_SECRET: Joi.string().min(32).required(),
  JWT_REFRESH_SECRET: Joi.string().min(32).required(),
  JWT_ISSUER: Joi.string().default('gps-tracking'),

  SMS_PROVIDER: Joi.string().default('console'),
  SMS_API_KEY: Joi.string().allow('').optional(),
  SMS_SENDER_ID: Joi.string().allow('').optional(),

  MAIL_PROVIDER: Joi.string().default('console'),
  MAIL_FROM: Joi.string().default('no-reply@yourapp.com'),
  MAIL_API_KEY: Joi.string().allow('').optional(),

  SEED_DEMO: Joi.boolean().default(false),
  /** Days to keep a cancelled organization before purge. 0 deletes immediately. */
  ORG_CANCELLATION_RETENTION_DAYS: Joi.number().integer().min(0).default(90),
  PLATFORM_SUPERADMIN_NAME: Joi.string().default('SuperAdmin'),
  PLATFORM_SUPERADMIN_EMAIL: Joi.string().email().optional(),
  PLATFORM_SUPERADMIN_PASSWORD: Joi.string().min(8).optional(),
});
