import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Knex } from "knex";
import pino from "pino";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../../src/app.js";
import { LocalFileStorage } from "../../../src/core/storage/index.js";
import {
  createExportWorker,
  csvField,
  exportRetentionJob,
} from "../../../src/modules/report/index.js";
import { cleanDb, closeTestDb, openTestDb } from "../../helpers/db.js";
import {
  bearer,
  login,
  seedOrg,
  seedPassenger,
  seedRoute,
  seedSite,
  seedTrip,
  seedUser,
  seedVehicle,
} from "../../helpers/fixtures.js";

let db: Knex;
let dir: string;
let storage: LocalFileStorage;
let orgId: string;
let siteA: string;
let siteB: string;
const tokens: Record<string, string> = {};
const app = () => createApp({ db, storage });
const get = (who: string, path: string) =>
  request(app()).get(path).set(bearer(tokens[who]));
const post = (who: string, path: string, body: object = {}) =>
  request(app()).post(path).set(bearer(tokens[who])).send(body);
const worker = (maxRows = 1000) =>
  createExportWorker({
    db,
    storage,
    logger: pino({ level: "silent" }),
    offlineSeconds: 300,
    intervalMs: 1000,
    maxRows,
    retentionDays: 7,
  });

const RANGE = "from=2026-11-01&to=2026-11-30";

beforeAll(async () => {
  db = await openTestDb();
  dir = await mkdtemp(join(tmpdir(), "gps-report-"));
  storage = new LocalFileStorage(dir);
});
afterAll(async () => {
  await cleanDb(db);
  await closeTestDb(db);
  await rm(dir, { recursive: true, force: true });
});

beforeEach(async () => {
  await cleanDb(db);
  orgId = await seedOrg(db, "alpha", { timezone: "Asia/Kolkata" });
  siteA = await seedSite(db, orgId, "A");
  siteB = await seedSite(db, orgId, "B");
  const busA = await seedVehicle(db, orgId, "KA01A0001", { site_id: siteA });
  const busB = await seedVehicle(db, orgId, "KA01B0001", { site_id: siteB });
  const rA = await seedRoute(db, orgId, siteA, "M1");
  const rB = await seedRoute(db, orgId, siteB, "B1");
  for (let day = 1; day <= 5; day += 1) {
    const date = `2026-11-0${day}`;
    await seedTrip(db, orgId, siteA, rA, {
      trip_date: date,
      vehicle_id: busA,
      status: "COMPLETED",
      planned_start: `${date}T02:00:00Z`,
      planned_end: `${date}T03:00:00Z`,
      started_at: `${date}T02:07:00Z`,
      ended_at: `${date}T03:01:00Z`,
    });
    await db("vehicle_daily_distance").insert({
      organization_id: orgId,
      vehicle_id: busA,
      day: date,
      distance_m: 10_000 + day,
    });
  }
  const tripB = await seedTrip(db, orgId, siteB, rB, {
    trip_date: "2026-11-02",
    vehicle_id: busB,
    planned_start: "2026-11-02T02:00:00Z",
    planned_end: "2026-11-02T03:00:00Z",
  });
  const rider = await seedPassenger(db, orgId, siteB, "=CMD()", {
    first_name: "=HYPERLINK(1)",
  });
  await db("trip_attendance").insert({
    organization_id: orgId,
    trip_id: tripB,
    passenger_id: rider,
    event: "ABSENT",
    marked_at: "2026-11-02T02:10:00Z",
  });
  await db("alerts").insert({
    organization_id: orgId,
    vehicle_id: busA,
    site_id: siteA,
    type: "OVERSPEED",
    severity: "WARNING",
    source: "TELEMETRY",
    dedupe_key: randomUUID(),
    triggered_at: "2026-11-03T04:00:00Z",
    last_occurred_at: "2026-11-03T04:00:00Z",
    created_at: "2026-11-03T04:00:00Z",
    data: JSON.stringify({ peakKmph: 72, limitKmph: 50 }),
  });

  const beta = await seedOrg(db, "beta");
  const betaSite = await seedSite(db, beta, "X");
  await seedTrip(
    db,
    beta,
    betaSite,
    await seedRoute(db, beta, betaSite, "X1"),
    {
      trip_date: "2026-11-02",
    },
  );

  await seedUser(db, orgId, {
    email: "admin@a.test",
    roles: [{ role: "org_admin" }],
  });
  await seedUser(db, orgId, {
    email: "other@a.test",
    roles: [{ role: "org_admin" }],
  });
  await seedUser(db, orgId, {
    email: "siteadmin@a.test",
    roles: [{ role: "site_admin", scope: "SITE", siteIds: [siteA] }],
  });
  await seedUser(db, orgId, {
    email: "tm@a.test",
    roles: [{ role: "transport_manager" }],
  });
  await seedUser(db, orgId, {
    email: "driver@a.test",
    roles: [{ role: "driver" }],
  });
  const [viewer] = await db("roles")
    .insert({ organization_id: orgId, name: "Viewer" })
    .returning("id");
  await db("role_permissions").insert({
    role_id: viewer.id,
    permission_code: "report.view",
  });
  await seedUser(db, orgId, {
    email: "viewer@a.test",
    roles: [{ role: viewer.id }],
  });
  for (const who of ["admin", "other", "siteadmin", "tm", "driver", "viewer"]) {
    tokens[who] = (await login(app(), "alpha", `${who}@a.test`)).accessToken;
  }
});

describe("report catalogue and preview", () => {
  it("lists the reports the caller may run", async () => {
    const admin = await get("admin", "/api/reports");
    expect(admin.body.data.map((r: { code: string }) => r.code)).toEqual([
      "TRIP_SUMMARY",
      "ATTENDANCE",
      "DISTANCE",
      "ALERTS",
      "OVERSPEED",
      "DEVICE_HEALTH",
    ]);
    expect(admin.body.data[0]).toMatchObject({
      dateRange: true,
      maxDays: 31,
      exportable: true,
    });
    const viewer = await get("viewer", "/api/reports");
    expect(viewer.body.data.map((r: { code: string }) => r.code)).not.toContain(
      "ATTENDANCE",
    );
    expect(viewer.body.data[0].exportable).toBe(false);
    expect((await get("driver", "/api/reports")).status).toBe(403);
  });

  it("pages a trip summary of the caller's organisation", async () => {
    const res = await get(
      "admin",
      `/api/reports/TRIP_SUMMARY?${RANGE}&pageSize=4&page=2`,
    );
    expect(res.status).toBe(200);
    expect(res.body.meta).toEqual({
      page: 2,
      pageSize: 4,
      total: 6,
      totalPages: 2,
    });
    expect(res.body.data.columns[0]).toEqual({ key: "tripDate", type: "date" });
    expect(res.body.data.rows).toHaveLength(2);
    const first = (await get("admin", `/api/reports/TRIP_SUMMARY?${RANGE}`))
      .body.data.rows[0];
    expect(first).toMatchObject({
      tripDate: "2026-11-01",
      routeCode: "M1",
      vehicleRegistration: "KA01A0001",
      status: "COMPLETED",
      startDelayMinutes: 7,
      plannedStart: "2026-11-01T02:00:00.000Z",
    });
  });

  it("applies site scope and filters", async () => {
    const site = await get("siteadmin", `/api/reports/TRIP_SUMMARY?${RANGE}`);
    expect(site.body.meta.total).toBe(5);
    const out = await get(
      "siteadmin",
      `/api/reports/TRIP_SUMMARY?${RANGE}&siteId=${siteB}`,
    );
    expect(out.status).toBe(403);
    const b = await get(
      "admin",
      `/api/reports/TRIP_SUMMARY?${RANGE}&siteId=${siteB}`,
    );
    expect(b.body.meta.total).toBe(1);
    const dist = await get(
      "admin",
      `/api/reports/DISTANCE?from=2026-11-02&to=2026-11-03`,
    );
    expect(dist.body.data.rows).toEqual([
      {
        day: "2026-11-02",
        vehicleRegistration: "KA01A0001",
        siteName: "Site A",
        distanceKm: 10,
      },
      {
        day: "2026-11-03",
        vehicleRegistration: "KA01A0001",
        siteName: "Site A",
        distanceKm: 10,
      },
    ]);
    const speed = await get("admin", `/api/reports/OVERSPEED?${RANGE}`);
    expect(speed.body.data.rows[0]).toMatchObject({
      peakSpeedKmph: 72,
      limitKmph: 50,
    });
    const alerts = await get("admin", `/api/reports/ALERTS?${RANGE}&type=SOS`);
    expect(alerts.body.meta.total).toBe(0);
    const health = await get("admin", "/api/reports/DEVICE_HEALTH");
    expect(health.status).toBe(200);
  });

  it("validates the date range", async () => {
    const cases: [string, number, string][] = [
      ["/api/reports/TRIP_SUMMARY", 400, "report.rangeRequired"],
      [
        "/api/reports/TRIP_SUMMARY?from=2026-11-05&to=2026-11-01",
        400,
        "report.rangeInvalid",
      ],
      [
        "/api/reports/TRIP_SUMMARY?from=2026-10-01&to=2026-11-01",
        400,
        "report.rangeTooLong",
      ],
      [
        "/api/reports/TRIP_SUMMARY?from=2026-13-01&to=2026-11-01",
        400,
        "report.invalidRequest",
      ],
      [
        "/api/reports/NOPE?from=2026-11-01&to=2026-11-02",
        404,
        "report.notFound",
      ],
    ];
    for (const [path, status, key] of cases) {
      const res = await get("admin", path);
      expect(res.status, path).toBe(status);
      expect(res.body.error.messageKey).toBe(key);
    }
    // 31 days inclusive is allowed.
    expect(
      (
        await get(
          "admin",
          "/api/reports/TRIP_SUMMARY?from=2026-11-01&to=2026-12-01",
        )
      ).status,
    ).toBe(200);
  });

  it("hides the attendance report without passenger.view", async () => {
    expect(
      (await get("viewer", `/api/reports/ATTENDANCE?${RANGE}`)).status,
    ).toBe(404);
    const res = await get("admin", `/api/reports/ATTENDANCE?${RANGE}`);
    expect(res.body.data.rows[0]).toMatchObject({
      event: "ABSENT",
      externalId: "=CMD()",
    });
  });
});

describe("report exports", () => {
  it("queues, runs in the worker, and downloads once through a link", async () => {
    const created = await post("admin", "/api/reports/ATTENDANCE/exports", {
      format: "csv",
      from: "2026-11-01",
      to: "2026-11-30",
    });
    expect(created.status).toBe(202);
    expect(created.body.data).toMatchObject({
      status: "QUEUED",
      reportCode: "ATTENDANCE",
    });
    const id = created.body.data.id;
    const early = await post(
      "admin",
      `/api/reports/exports/${id}/download-link`,
    );
    expect(early.status).toBe(409);
    expect(early.body.error.messageKey).toBe("report.exportNotReady");

    expect(await worker().drain()).toBe(1);
    const done = await get("admin", `/api/reports/exports/${id}`);
    expect(done.body.data).toMatchObject({ status: "COMPLETED", rowCount: 1 });
    expect(done.body.data.sizeBytes).toBeGreaterThan(0);

    // Other users (same org) can't see or download it.
    expect((await get("other", `/api/reports/exports/${id}`)).status).toBe(404);
    expect(
      (await post("other", `/api/reports/exports/${id}/download-link`)).status,
    ).toBe(404);

    const link = await post(
      "admin",
      `/api/reports/exports/${id}/download-link`,
    );
    expect(link.status).toBe(200);
    expect(link.body.data.url).toMatch(
      new RegExp(`^/api/reports/exports/${id}/file\\?token=`),
    );
    const file = await request(app()).get(link.body.data.url);
    expect(file.status).toBe(200);
    expect(file.headers["content-type"]).toContain("text/csv");
    expect(file.headers["content-disposition"]).toContain(
      'filename="attendance-2026-11-01_2026-11-30.csv"',
    );
    const lines = file.text
      .replace(/^\uFEFF/, "")
      .trim()
      .split("\r\n");
    expect(lines[0]).toBe(
      "tripDate,routeCode,passengerName,externalId,stopName,event,markedAt",
    );
    // Formula-looking text is neutralised (CSV injection).
    expect(lines[1]).toContain("'=HYPERLINK(1)");
    expect(lines[1]).toContain("'=CMD()");

    // Single use.
    const again = await request(app()).get(link.body.data.url);
    expect(again.status).toBe(404);
    expect(again.body.error.messageKey).toBe("report.downloadLinkInvalid");
    const forged = await request(app()).get(
      `/api/reports/exports/${id}/file?token=nope`,
    );
    expect(forged.status).toBe(404);

    const audit = await db("audit_logs")
      .where({ entity_id: id })
      .orderBy("created_at")
      .pluck("action");
    expect(audit).toEqual([
      "REPORT_EXPORT_REQUESTED",
      "REPORT_EXPORT_DOWNLOADED",
    ]);
  });

  it("keeps the requester's site scope in the job", async () => {
    const created = await post(
      "siteadmin",
      "/api/reports/TRIP_SUMMARY/exports",
      {
        from: "2026-11-01",
        to: "2026-11-30",
      },
    );
    await worker().drain();
    const job = await get(
      "siteadmin",
      `/api/reports/exports/${created.body.data.id}`,
    );
    expect(job.body.data.rowCount).toBe(5);
  });

  it("claims each job once across concurrent workers", async () => {
    const ids: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      const res = await post("admin", "/api/reports/DISTANCE/exports", {
        from: "2026-11-01",
        to: "2026-11-30",
      });
      ids.push(res.body.data.id);
    }
    const counts = await Promise.all([
      worker().drain(),
      worker().drain(),
      worker().drain(),
    ]);
    expect(counts.reduce((a, b) => a + b, 0)).toBe(3);
    const rows = await db("report_export_jobs").whereIn("id", ids);
    expect(
      rows.every((r) => r.status === "COMPLETED" && r.attempts === 1),
    ).toBe(true);
    // Limit of unfinished exports per user.
    for (let i = 0; i < 3; i += 1) {
      await post("admin", "/api/reports/DISTANCE/exports", {
        from: "2026-11-01",
        to: "2026-11-02",
      });
    }
    const fourth = await post("admin", "/api/reports/DISTANCE/exports", {
      from: "2026-11-01",
      to: "2026-11-02",
    });
    expect(fourth.status).toBe(429);
    expect(fourth.body.error.messageKey).toBe("report.tooManyExports");
  });

  it("refuses PDF, too many rows, and export without report.export", async () => {
    const pdf = await post("admin", "/api/reports/DISTANCE/exports", {
      format: "pdf",
      from: "2026-11-01",
      to: "2026-11-30",
    });
    expect(pdf.body.error.messageKey).toBe("report.formatUnsupported");
    expect(
      (
        await post("viewer", "/api/reports/DISTANCE/exports", {
          from: "2026-11-01",
          to: "2026-11-30",
        })
      ).status,
    ).toBe(403);
    const big = await post("admin", "/api/reports/DISTANCE/exports", {
      from: "2026-11-01",
      to: "2026-11-30",
    });
    await worker(2).drain();
    const job = await get("admin", `/api/reports/exports/${big.body.data.id}`);
    expect(job.body.data).toMatchObject({
      status: "FAILED",
      errorKey: "report.exportTooManyRows",
    });
  });

  it("expires old exports: file deleted, link refused", async () => {
    const created = await post("admin", "/api/reports/DISTANCE/exports", {
      from: "2026-11-01",
      to: "2026-11-30",
    });
    const id = created.body.data.id;
    await worker().drain();
    expect(await readdir(join(dir, "exports", orgId))).toContain(`${id}.csv`);
    await db("report_export_jobs")
      .where({ id })
      .update({ expires_at: new Date(Date.now() - 1000) });
    const expired = await db.transaction((trx) =>
      exportRetentionJob(storage).run(trx),
    );
    expect(expired).toBe(1);
    expect(await readdir(join(dir, "exports", orgId))).not.toContain(
      `${id}.csv`,
    );
    const link = await post(
      "admin",
      `/api/reports/exports/${id}/download-link`,
    );
    expect(link.status).toBe(410);
    expect(link.body.error.messageKey).toBe("report.exportExpired");
  });
});

describe("csvField", () => {
  it("quotes and neutralises formulas in text only", () => {
    expect(csvField('a,"b"', "text")).toBe('"a,""b"""');
    expect(csvField("@SUM(1)", "text")).toBe("'@SUM(1)");
    expect(csvField(-5, "number")).toBe("-5");
    expect(csvField(null, "text")).toBe("");
    expect(csvField(true, "boolean")).toBe("true");
  });
});
