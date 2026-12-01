import type { Knex } from "knex";
import { createDb } from "../../src/core/db/index.js";
import {
  loadConfig,
  resetConfig,
  setConfig,
  type Config,
} from "../../src/config.js";

export const MIGRATIONS_DIR = new URL(
  "../../src/core/db/migrations",
  import.meta.url,
).pathname;

/** Config from vitest.config.ts's env, with per-test overrides of auth settings. */
export function testConfig(auth: Partial<Config["auth"]> = {}): Config {
  const config = loadConfig(process.env);
  return { ...config, auth: { ...config.auth, ...auth } };
}

/**
 * Connects to TEST_DATABASE_URL, applies every migration and installs the
 * test config. Call in beforeAll; pair with closeTestDb in afterAll.
 */
export async function openTestDb(): Promise<Knex> {
  const databaseUrl = process.env.TEST_DATABASE_URL;
  if (!databaseUrl) {
    throw new Error(
      "Missing TEST_DATABASE_URL (route tests need a reachable Postgres)",
    );
  }
  setConfig(testConfig());
  const db = createDb(databaseUrl);
  await db.migrate.latest({ directory: MIGRATIONS_DIR });
  return db;
}

export async function closeTestDb(db: Knex): Promise<void> {
  resetConfig();
  await db.destroy();
}

/**
 * Deletes everything tests create, children first. The seeded catalogue
 * (permissions, system roles and their permissions) stays.
 */
export async function cleanDb(db: Knex): Promise<void> {
  await db("user_role_sites").del();
  await db("user_roles").del();
  await db("role_permissions")
    .whereIn(
      "role_id",
      db("roles").select("id").whereNotNull("organization_id"),
    )
    .del();
  await db("roles").whereNotNull("organization_id").del();
  await db("notification_templates").whereNotNull("organization_id").del();
  for (const table of [
    "domain_event_deliveries",
    "domain_events",
    "audit_logs",
    "files",
    "report_export_jobs",
    "invoices",
    "notification_deliveries",
    "notifications",
    "notification_preferences",
    "user_push_tokens",
    "alerts",
    "vehicle_alert_state",
    "alert_rules",
    "device_alarms",
    "positions",
    "vehicle_daily_distance",
    "vehicle_live_status",
    "device_status",
    "trip_attendance",
    "import_jobs",
    "passenger_transport",
    "passenger_guardians",
    "passengers",
    "trip_stop_events",
    "trips",
    "route_stops",
    "routes",
    "stops",
    "vehicle_staff",
    "vehicle_devices",
    "staff_profiles",
    "vehicles",
    "site_holidays",
    "devices",
    "subscriptions",
    "plans",
    "otp_codes",
    "password_resets",
    "user_sessions",
    "users",
    "sites",
    "organizations",
    "platform_users",
    "rate_limits",
  ]) {
    await db(table).del();
  }
}
