import type { Knex } from "knex";
import pino from "pino";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { positionsRetentionJob } from "../../../src/modules/tracking/index.js";
import { MaintenanceScheduler } from "../../../src/modules/system/index.js";
import { closeTestDb, openTestDb } from "../../helpers/db.js";

let db: Knex;

const monthKey = (offset: number, now = new Date()) => {
  const d = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1),
  );
  return {
    name: `positions_${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}`,
    from: d.toISOString(),
    to: new Date(
      Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1),
    ).toISOString(),
  };
};

async function partitions(): Promise<string[]> {
  const { rows } = (await db.raw(
    `SELECT c.relname AS name FROM pg_inherits i
       JOIN pg_class c ON c.oid = i.inhrelid JOIN pg_class p ON p.oid = i.inhparent
      WHERE p.relname = 'positions' ORDER BY c.relname`,
  )) as { rows: { name: string }[] };
  return rows.map((r) => r.name);
}

async function createMonth(offset: number): Promise<string> {
  const m = monthKey(offset);
  await db.raw(
    `CREATE TABLE IF NOT EXISTS ?? PARTITION OF positions FOR VALUES FROM ('${m.from}') TO ('${m.to}')`,
    [m.name],
  );
  return m.name;
}

/** Old partitions this test creates (dropped again at the end, whatever happens). */
const created: string[] = [];

beforeAll(async () => {
  db = await openTestDb();
});
afterEach(async () => {
  for (const name of created.splice(0)) {
    await db.raw("DROP TABLE IF EXISTS ??", [name]);
  }
});
afterAll(() => closeTestDb(db));

describe("positions partition retention", () => {
  it("drops monthly partitions older than N months; keeps recent, current, next and DEFAULT", async () => {
    for (const offset of [-15, -13, -12, -3, 0, 1]) {
      created.push(await createMonth(offset));
    }
    const dropped = await db.transaction((trx) =>
      positionsRetentionJob(12).run(trx),
    );
    expect(dropped).toBe(2);
    const left = await partitions();
    expect(left).not.toContain(monthKey(-15).name);
    expect(left).not.toContain(monthKey(-13).name);
    for (const offset of [-12, -3, 0, 1]) {
      expect(left).toContain(monthKey(offset).name);
    }
    expect(left).toContain("positions_default");
    // Idempotent.
    expect(
      await db.transaction((trx) => positionsRetentionJob(12).run(trx)),
    ).toBe(0);
  });

  it("never drops the current or next month, even with a 1-month window; 0 disables it", async () => {
    for (const offset of [-2, -1, 0, 1])
      created.push(await createMonth(offset));
    expect(
      await db.transaction((trx) => positionsRetentionJob(0).run(trx)),
    ).toBe(0);
    expect(
      await db.transaction((trx) => positionsRetentionJob(1).run(trx)),
    ).toBe(1);
    const left = await partitions();
    expect(left).not.toContain(monthKey(-2).name);
    for (const offset of [-1, 0, 1]) {
      expect(left).toContain(monthKey(offset).name);
    }
  });

  it("runs on one instance at a time (advisory lock) through the maintenance scheduler", async () => {
    created.push(await createMonth(-20));
    const scheduler = new MaintenanceScheduler(
      db,
      [positionsRetentionJob(12)],
      pino({ level: "silent" }),
      60_000,
    );
    await db.transaction(async (trx) => {
      await trx.raw(
        "SELECT pg_advisory_xact_lock(hashtextextended('maintenance:positions-partitions', 10))",
      );
      expect(await scheduler.runOnce()).toEqual({
        "positions-partitions": "skipped",
      });
    });
    expect(await partitions()).toContain(monthKey(-20).name);
    expect(await scheduler.runOnce()).toEqual({ "positions-partitions": 1 });
    expect(await partitions()).not.toContain(monthKey(-20).name);
    expect(scheduler.lastRunAt).toBeInstanceOf(Date);
  });
});
