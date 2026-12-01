import knexFactory, { type Knex } from "knex";
import pg from "pg";
import { loadConfig } from "../../config.js";

/**
 * `date` columns come back as their 'YYYY-MM-DD' text: node-postgres would
 * otherwise build a Date at local midnight, shifting the day in any non-UTC
 * process. Timestamps (timestamptz) still parse to Date.
 */
function configureTypes(): void {
  pg.types.setTypeParser(pg.types.builtins.DATE, (value: string) => value);
}

let instance: Knex | undefined;

/** Lazily-created shared Knex instance. Call `setDb` in tests to inject a test database. */
export function getDb(): Knex {
  if (!instance) {
    const { databaseUrl } = loadConfig();
    configureTypes();
    instance = knexFactory({ client: "pg", connection: databaseUrl });
  }
  return instance;
}

export function setDb(db: Knex): void {
  instance = db;
}

export function resetDb(): void {
  instance = undefined;
}

export function createDb(databaseUrl: string): Knex {
  configureTypes();
  return knexFactory({ client: "pg", connection: databaseUrl });
}

export type { Knex };
