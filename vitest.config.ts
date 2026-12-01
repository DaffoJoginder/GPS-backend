import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    environment: "node",
    // Route tests share one Postgres database, so files run one at a time.
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 30_000,
    env: {
      DATABASE_URL: "postgres://gps:gps@localhost:5432/gps-test",
      TEST_DATABASE_URL: "postgres://gps:gps@localhost:5432/gps-test",
      LOG_LEVEL: "silent",
      JWT_ACCESS_SECRET: "test-access-secret-at-least-32-characters-long",
      COOKIE_SECURE: "false",
      APP_BASE_URL: "http://app.test",
      SMS_PROVIDER: "log",
      MAIL_PROVIDER: "log",
      REFRESH_REUSE_GRACE_SECONDS: "0",
    },
  },
});
