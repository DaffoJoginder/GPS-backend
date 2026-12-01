import type { Knex } from "knex";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";
import { getLogger } from "../../../src/core/logger/index.js";
import {
  createTripScheduler,
  TRIP_SCHEDULER_LOCK_KEY,
} from "../../../src/modules/transport/index.js";
import { cleanDb, closeTestDb, openTestDb } from "../../helpers/db.js";
import {
  seedOrg,
  seedRoute,
  seedSite,
  seedStop,
  seedTrip,
} from "../../helpers/fixtures.js";

let db: Knex;
let orgId: string;
let siteA: string;
let route: string;
const scheduler = () => createTripScheduler(db, getLogger(), 60_000);
// Monday 30 Nov 2026, 10:00 in India.
const now = new Date("2026-11-30T04:30:00Z");

beforeAll(async () => {
  db = await openTestDb();
});
beforeEach(async () => {
  orgId = await seedOrg(db, "alpha");
  siteA = await seedSite(db, orgId, "A");
  const s1 = await seedStop(db, orgId, siteA, "One");
  const s2 = await seedStop(db, orgId, siteA, "Two");
  route = await seedRoute(db, orgId, siteA, "A1", [
    [s1, "14:00"],
    [s2, "14:30"],
  ]);
});
afterEach(() => cleanDb(db));
afterAll(() => closeTestDb(db));

describe("TripScheduler.tick", () => {
  it("generates today's and tomorrow's trips (site time zone) and is idempotent", async () => {
    // Suspended organisations and deleted sites are skipped.
    const other = await seedOrg(db, "beta", { status: "SUSPENDED" });
    const otherSite = await seedSite(db, other, "Z");
    await seedRoute(db, other, otherSite, "Z1", [
      [await seedStop(db, other, otherSite, "x"), "07:00"],
      [await seedStop(db, other, otherSite, "y"), "08:00"],
    ]);

    const first = await scheduler().tick(now);
    expect(first).toEqual({ ran: true, created: 2, missed: 0, autoEnded: 0 });
    const dates = (
      await db("trips").where({ route_id: route }).orderBy("trip_date")
    ).map((t: { trip_date: string }) => t.trip_date);
    expect(dates).toEqual(["2026-11-30", "2026-12-01"]);
    expect((await scheduler().tick(now)).created).toBe(0);
    expect(await db("trips").where({ organization_id: other })).toHaveLength(0);
  });

  it("marks unstarted trips missed and ends overdue ones", async () => {
    const late = await seedTrip(db, orgId, siteA, route, {
      trip_date: "2026-11-29",
      planned_start: "2026-11-30T03:00:00Z",
      planned_end: "2026-11-30T03:30:00Z",
    });
    const soon = await seedTrip(db, orgId, siteA, route, {
      trip_date: "2026-11-28",
      planned_start: "2026-11-30T04:00:00Z",
      planned_end: "2026-11-30T04:20:00Z",
    });
    const overdue = await seedTrip(db, orgId, siteA, route, {
      trip_date: "2026-11-27",
      status: "IN_PROGRESS",
      started_at: "2026-11-30T00:00:00Z",
      planned_start: "2026-11-30T00:00:00Z",
      planned_end: "2026-11-30T02:00:00Z",
    });
    const result = await scheduler().tick(now);
    expect(result).toMatchObject({ ran: true, missed: 1, autoEnded: 1 });
    const status = async (id: string) =>
      (await db("trips").where({ id }).first()) as {
        status: string;
        note: string | null;
        ended_at: Date | null;
      };
    expect(await status(late)).toMatchObject({
      status: "MISSED",
      note: "transport.tripMissed",
    });
    expect((await status(soon)).status).toBe("SCHEDULED");
    const ended = await status(overdue);
    expect(ended).toMatchObject({
      status: "COMPLETED",
      note: "transport.tripAutoEnded",
    });
    expect(ended.ended_at?.toISOString()).toBe(now.toISOString());

    // Emitted in the tick's transaction.
    const events = await db("domain_events").orderBy("type");
    expect(
      events.map((e) => [e.type, e.aggregate_id, e.organization_id]),
    ).toEqual([
      ["trip.ended", overdue, orgId],
      ["trip.missed", late, orgId],
    ]);
    expect(events[0].payload).toMatchObject({
      auto: true,
      endedBy: null,
      endedAt: now.toISOString(),
    });
    expect(events[1].payload).toMatchObject({
      plannedStart: "2026-11-30T03:00:00.000Z",
      markedAt: now.toISOString(),
    });
    // A second tick changes nothing and emits nothing.
    await scheduler().tick(now);
    expect(await db("domain_events")).toHaveLength(2);
  });

  it("does nothing while another instance holds the lock", async () => {
    await db.transaction(async (trx) => {
      await trx.raw("SELECT pg_advisory_xact_lock(?)", [
        TRIP_SCHEDULER_LOCK_KEY,
      ]);
      expect(await scheduler().tick(now)).toEqual({
        ran: false,
        created: 0,
        missed: 0,
        autoEnded: 0,
      });
    });
    expect(await db("trips")).toHaveLength(0);
    expect((await scheduler().tick(now)).ran).toBe(true);
  });

  it("creates each trip once when instances tick at the same time", async () => {
    const results = await Promise.all(
      Array.from({ length: 4 }, () => scheduler().tick(now)),
    );
    expect(results.some((r) => r.ran)).toBe(true);
    expect(results.reduce((sum, r) => sum + r.created, 0)).toBe(2);
    expect(await db("trips")).toHaveLength(2);
  });
});
