import request from "supertest";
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
import { createApp } from "../../../src/app.js";
import { cleanDb, closeTestDb, openTestDb } from "../../helpers/db.js";
import { FakeGeocoder } from "../../helpers/fake-geocoder.js";
import {
  bearer,
  login,
  seedOrg,
  seedPassenger,
  seedPlan,
  seedRoute,
  seedSite,
  seedStop,
  seedUser,
  subscribe,
} from "../../helpers/fixtures.js";

let db: Knex;
let orgId: string;
let siteA: string;
let siteB: string;
let admin: string;
let siteAdmin: string;
let manager: string;
const app = () => createApp({ db, geocoder: new FakeGeocoder() });

beforeAll(async () => {
  db = await openTestDb();
});
beforeEach(async () => {
  orgId = await seedOrg(db, "alpha");
  siteA = await seedSite(db, orgId, "A");
  siteB = await seedSite(db, orgId, "B");
  await seedUser(db, orgId, {
    email: "admin@alpha.test",
    roles: [{ role: "org_admin" }],
  });
  await seedUser(db, orgId, {
    email: "site@alpha.test",
    roles: [{ role: "site_admin", scope: "SITE", siteIds: [siteA] }],
  });
  await seedUser(db, orgId, {
    email: "tm@alpha.test",
    roles: [{ role: "transport_manager" }],
  });
  admin = (await login(app(), "alpha", "admin@alpha.test")).accessToken;
  siteAdmin = (await login(app(), "alpha", "site@alpha.test")).accessToken;
  manager = (await login(app(), "alpha", "tm@alpha.test")).accessToken;
  const gate = await seedStop(db, orgId, siteA, "Main Gate");
  const school = await seedStop(db, orgId, siteA, "School");
  await seedRoute(db, orgId, siteA, "P1", [
    [gate, "07:00"],
    [school, "07:30"],
  ]);
});
afterEach(() => cleanDb(db));
afterAll(() => closeTestDb(db));

const HEADER =
  "external_id,first_name,last_name,grade,section,guardian_name,guardian_phone,guardian_relation,pickup_route_code,pickup_stop_name,drop_route_code,drop_stop_name";

const upload = (
  csv: string | Buffer,
  { token = admin, siteId = siteA, fileName = "riders.csv" } = {},
) =>
  request(app())
    .post(
      `/api/passengers/import?siteId=${siteId}&fileName=${encodeURIComponent(fileName)}`,
    )
    .set(bearer(token))
    .set("Content-Type", "text/csv")
    .send(typeof csv === "string" ? csv : csv.toString());

const goodFile = [
  HEADER,
  'A1,Asha,"Rao, Jr",5,B,Meera Rao,+919810000001,mother,p1,main gate,,',
  "A2,Bala,,5,A,Meera Rao,+91 98100 00001,MOTHER,,,,",
  "A3,Chitra,,6,,,,,,,,",
].join("\r\n");

describe("POST /api/passengers/import", () => {
  it("imports rows with guardians and transport, and a job record", async () => {
    const res = await upload(goodFile);
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      status: "COMPLETED",
      fileName: "riders.csv",
      site: { id: siteA, name: "Site A" },
      totalRows: 3,
      createdCount: 3,
      updatedCount: 0,
      failedCount: 0,
      errors: [],
    });
    const asha = await db("passengers").where({ external_id: "A1" }).first();
    expect(asha).toMatchObject({
      first_name: "Asha",
      last_name: "Rao, Jr",
      profile: { grade: "5", section: "B" },
    });
    // Siblings share one guardian account.
    const guardians = await db("users").where({ persona: "rider" });
    expect(guardians).toHaveLength(1);
    expect(await db("passenger_guardians")).toHaveLength(2);
    const [leg] = await db("passenger_transport").where({
      passenger_id: asha.id,
    });
    expect(leg.pickup_route_id).not.toBeNull();
    expect(leg.drop_route_id).toBeNull();

    const job = await request(app())
      .get(`/api/passengers/import-jobs/${res.body.data.id}`)
      .set(bearer(admin));
    expect(job.body.data.createdCount).toBe(3);
    const jobs = await request(app())
      .get("/api/passengers/import-jobs")
      .set(bearer(admin));
    expect(jobs.body.meta.total).toBe(1);
  });

  it("is idempotent: importing the same file again only updates", async () => {
    await upload(goodFile);
    const again = await upload(goodFile);
    expect(again.body.data).toMatchObject({
      createdCount: 0,
      updatedCount: 3,
      failedCount: 0,
    });
    expect(await db("passengers")).toHaveLength(3);
    expect(await db("passenger_guardians")).toHaveLength(2);
    expect(await db("passenger_transport")).toHaveLength(1);
    expect(await db("users").where({ persona: "rider" })).toHaveLength(1);
  });

  it("reports each bad row with its number, column and message key", async () => {
    await seedPassenger(db, orgId, siteB, "B9");
    const csv = [
      HEADER,
      "A1,Asha,,,,,+91 12,MOTHER,,,,",
      ",NoId,,,,,,,,,,",
      "A2,,,,,,,,,,,",
      "A3,Chitra,,,,Ma,+919810000003,AUNTIE,,,,",
      "A4,Dev,,,,Ma,+919810000004,MOTHER,XX,Gate,,",
      "A5,Esha,,,,Ma,+919810000005,MOTHER,P1,Nowhere,,",
      "A6,Farah,,,,,,,P1,,,",
      "A7,Gita,,,,,,,P1,Main Gate,,",
      "A8,Hari,,,,,,,,,,",
      "a8,Hari again,,,,,,,,,,",
    ].join("\n");
    const res = await upload(csv);
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      totalRows: 10,
      createdCount: 1,
      failedCount: 9,
    });
    expect(
      res.body.data.errors.map(
        (e: { row: number; messageKey: string; field: string | null }) => [
          e.row,
          e.messageKey,
          e.field,
        ],
      ),
    ).toEqual([
      [2, "passenger.importInvalidValue", "guardian_phone"],
      [3, "passenger.importInvalidValue", "external_id"],
      [4, "passenger.importInvalidValue", "first_name"],
      [5, "passenger.importInvalidValue", "guardian_relation"],
      [6, "passenger.importRouteNotFound", "pickup_route_code"],
      [7, "passenger.stopNotOnRoute", "pickup_stop_name"],
      [8, "passenger.importInvalidValue", "pickup_stop_name"],
      // A rider with transport needs a guardian who receives alerts.
      [9, "passenger.guardianAlertsRequired", null],
      [11, "passenger.importDuplicateRow", "external_id"],
    ]);
    // Row 9 rolled back entirely: no half-imported passenger.
    expect(await db("passengers").where({ external_id: "A7" })).toHaveLength(0);
  });

  it("stops at the plan's passenger limit, row by row", async () => {
    await subscribe(db, orgId, await seedPlan(db, { max_passengers: 2 }));
    const res = await upload(goodFile);
    expect(res.body.data).toMatchObject({ createdCount: 2, failedCount: 1 });
    expect(res.body.data.errors[0]).toMatchObject({
      row: 4,
      externalId: "A3",
      messageKey: "passenger.planLimit",
    });
  });

  it("refuses files over 1 MiB, over 5000 rows, empty or without required columns", async () => {
    const big = await upload(`${HEADER}\n${"x".repeat(1024 * 1024)}`);
    expect(big.status).toBe(413);
    expect(big.body.error.messageKey).toBe("passenger.importTooLarge");

    const rows = Array.from({ length: 5001 }, (_, i) => `R${i},N`);
    const many = await upload(["external_id,first_name", ...rows].join("\n"));
    expect(many.status).toBe(413);
    expect(many.body.error).toMatchObject({
      messageKey: "passenger.importTooManyRows",
      limit: 5000,
    });

    const empty = await upload(`${HEADER}\n\n`);
    expect(empty.status).toBe(400);
    expect(empty.body.error.messageKey).toBe("passenger.importEmpty");

    const missing = await upload("name,phone\nAsha,+919810000001");
    expect(missing.status).toBe(400);
    expect(missing.body.error).toMatchObject({
      messageKey: "passenger.importMissingColumns",
      columns: ["external_id", "first_name"],
    });
    expect(await db("import_jobs")).toHaveLength(0);
    expect(await db("passengers")).toHaveLength(0);
  });

  it("accepts exactly 5000 rows", async () => {
    const rows = Array.from({ length: 5000 }, (_, i) => `R${i},N`);
    const res = await upload(["external_id,first_name", ...rows].join("\n"));
    expect(res.status).toBe(201);
    expect(res.body.data.createdCount).toBe(5000);
  }, 120_000);

  it("needs passenger.import at the site", async () => {
    const other = await upload(goodFile, { token: siteAdmin, siteId: siteB });
    expect(other.status).toBe(403);
    expect(other.body.error.messageKey).toBe("access.scopeOutOfBounds");
    const noPermission = await upload(goodFile, { token: manager });
    expect(noPermission.status).toBe(403);
    expect(noPermission.body.error.messageKey).toBe("auth.forbidden");
    const badSite = await upload(goodFile, { siteId: "nope" });
    expect(badSite.status).toBe(400);
    const foreign = await seedSite(db, await seedOrg(db, "beta"), "Z");
    expect((await upload(goodFile, { siteId: foreign })).status).toBe(404);
  });

  it("hides other organisations' import jobs", async () => {
    const other = await seedOrg(db, "beta");
    const [job] = await db("import_jobs")
      .insert({ organization_id: other, file_sha256: "x" })
      .returning("id");
    const res = await request(app())
      .get(`/api/passengers/import-jobs/${job.id}`)
      .set(bearer(admin));
    expect(res.status).toBe(404);
    expect(res.body.error.messageKey).toBe("passenger.importJobNotFound");
  });
});
