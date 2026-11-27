import { ACCESS_SCHEMA_SQL } from './access-schema.sql.js';
import { ALERTS_SCHEMA_SQL } from './alerts-schema.sql.js';
import { AUTH_SCHEMA_SQL } from './auth-schema.sql.js';
import { BILLING_SCHEMA_SQL } from './billing-schema.sql.js';
import { FLEET_SCHEMA_SQL } from './fleet-schema.sql.js';
import { INDUSTRY_SCHEMA_SQL } from './industry-schema.sql.js';
import { NOTIFICATIONS_SCHEMA_SQL } from './notifications-schema.sql.js';
import { PLATFORM_SCHEMA_SQL } from './platform-schema.sql.js';
import { REPORTS_SCHEMA_SQL } from './reports-schema.sql.js';
import { SCHOOLS_SCHEMA_SQL } from './schools-schema.sql.js';
import { STUDENTS_SCHEMA_SQL } from './students-schema.sql.js';
import { SYSTEM_SCHEMA_SQL } from './system-schema.sql.js';
import { TRACKING_SCHEMA_SQL } from './tracking-schema.sql.js';
import { TRANSPORT_SCHEMA_SQL } from './transport-schema.sql.js';

/** Ordered IF NOT EXISTS DDL. Phase 3 runs as its own numbered migration after this. */
export const INITIAL_SCHEMA_SQLS = [
  AUTH_SCHEMA_SQL,
  PLATFORM_SCHEMA_SQL,
  BILLING_SCHEMA_SQL,
  INDUSTRY_SCHEMA_SQL,
  ACCESS_SCHEMA_SQL,
  SCHOOLS_SCHEMA_SQL,
  SYSTEM_SCHEMA_SQL,
  FLEET_SCHEMA_SQL,
  TRANSPORT_SCHEMA_SQL,
  STUDENTS_SCHEMA_SQL,
  TRACKING_SCHEMA_SQL,
  ALERTS_SCHEMA_SQL,
  NOTIFICATIONS_SCHEMA_SQL,
  REPORTS_SCHEMA_SQL,
];
