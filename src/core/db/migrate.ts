// Run with: npm run migrate / npm run migrate:rollback
// Reads DATABASE_URL directly so it can target the app DB or a test DB.
import "dotenv/config";
import { existsSync } from "node:fs";
import { createDb } from "./db.js";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error("Missing DATABASE_URL");
}

// Numbered, cross-module migrations (001_<table>.ts, ...) live here. tsc does
// not emit an empty folder, so a build with no migrations yet has nothing to run.
const directory = new URL("./migrations", import.meta.url).pathname;
if (!existsSync(directory)) {
  console.log("latest: nothing to do (no migrations yet)");
  process.exit(0);
}

const direction = process.argv[2] === "rollback" ? "rollback" : "latest";
const db = createDb(databaseUrl);
const migrationConfig = { directory };

const result =
  direction === "rollback"
    ? await db.migrate.rollback(migrationConfig)
    : await db.migrate.latest(migrationConfig);

const [, migrations] = result as [number, string[]];
console.log(
  `${direction}: ${migrations.length === 0 ? "nothing to do" : migrations.join(", ")}`,
);

await db.destroy();
