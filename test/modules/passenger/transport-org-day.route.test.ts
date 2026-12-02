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
  vi,
} from "vitest";
import { createApp } from "../../../src/app.js";
import { addDays } from "../../../src/modules/transport/index.js";
import { cleanDb, closeTestDb, openTestDb } from "../../helpers/db.js";
import { FakeGeocoder } from "../../helpers/fake-geocoder.js";
import {
  bearer,
  login,
  seedOrg,
  seedPassenger,
  seedRoute,
  seedSite,
  seedStop,
  seedUser,
} from "../../helpers/fixtures.js";

// 20:00 UTC is 01:30 the next day in Asia/Kolkata: the UTC date and the
// organisation's date differ, and "today" must be the organisation's. The
// clock is pinned to tomorrow (UTC) so sessions and role validity, which
// Postgres checks against its own clock, are still in force.
const UTC_TODAY = addDays(new Date().toISOString().slice(0, 10), 1);
const NOW = new Date(`${UTC_TODAY}T20:00:00Z`);
const LOCAL_TODAY = addDays(UTC_TODAY, 1);
const EARLIER = addDays(UTC_TODAY, -18);

let db: Knex;
let admin: string;
let siteA: string;
let passenger: string;
let route: string;
let gate: string;
let school: string;
const app = () => createApp({ db, geocoder: new FakeGeocoder() });

beforeAll(async () => {
  db = await openTestDb();
});
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  const orgId = await seedOrg(db, "alpha", { timezone: "Asia/Kolkata" });
  siteA = await seedSite(db, orgId, "A");
  await seedUser(db, orgId, {
    email: "admin@alpha.test",
    roles: [{ role: "org_admin" }],
  });
  admin = (await login(app(), "alpha", "admin@alpha.test")).accessToken;
  gate = await seedStop(db, orgId, siteA, "Gate");
  school = await seedStop(db, orgId, siteA, "School");
  route = await seedRoute(db, orgId, siteA, "P1", [
    [gate, "07:00"],
    [school, "07:30"],
  ]);
  passenger = await seedPassenger(db, orgId, siteA, "A1");
  await send("post", `/api/passengers/${passenger}/guardians`, {
    name: "Meera",
    phone: "+919810000001",
    relation: "MOTHER",
  });
});
afterEach(async () => {
  vi.useRealTimers();
  await cleanDb(db);
});
afterAll(() => closeTestDb(db));

const get = (path: string) => request(app()).get(path).set(bearer(admin));
const send = (method: "post" | "put" | "delete", path: string, body?: object) =>
  request(app())[method](path).set(bearer(admin)).send(body);

/** Gate from earlier, then School from the organisation's today. */
async function assignTwice() {
  for (const [stop, validFrom] of [
    [gate, EARLIER],
    [school, LOCAL_TODAY],
  ]) {
    const res = await send("put", `/api/passengers/${passenger}/transport`, {
      pickupRouteId: route,
      pickupStopId: stop,
      validFrom,
    });
    expect(res.status).toBe(200);
  }
}

describe("transport 'today' is the organisation's local day", () => {
  it("picks the assignment in force on the org-local date", async () => {
    await assignTwice();
    const view = await get(`/api/passengers/${passenger}/transport`);
    expect(view.status).toBe(200);
    expect(view.body.data.current).toMatchObject({
      pickup: { stopId: school },
      validFrom: LOCAL_TODAY,
    });
    const list = await get(`/api/passengers`);
    expect(list.body.data[0].transport.pickup).toMatchObject({
      stopId: school,
    });
  });

  it("ends transport from the org-local date", async () => {
    await assignTwice();
    const res = await send("delete", `/api/passengers/${passenger}/transport`);
    expect(res.status).toBe(204);
    const view = await get(`/api/passengers/${passenger}/transport`);
    expect(view.body.data.current).toBeNull();
    // Today's assignment never began; the earlier one ran through yesterday
    // (org-local), which is the UTC date.
    expect(
      view.body.data.history.map(
        (h: { validFrom: string; validTo: string | null }) => [
          h.validFrom,
          h.validTo,
        ],
      ),
    ).toEqual([[EARLIER, UTC_TODAY]]);
  });

  it("imports a new assignment from the org-local date", async () => {
    const csv = [
      "external_id,first_name,guardian_name,guardian_phone,guardian_relation,pickup_route_code,pickup_stop_name",
      "B1,Bala,Ravi,+919810000002,FATHER,P1,Gate",
    ].join("\r\n");
    const res = await request(app())
      .post(`/api/passengers/import?siteId=${siteA}`)
      .set(bearer(admin))
      .set("Content-Type", "text/csv")
      .send(csv);
    expect(res.status).toBe(201);
    expect(res.body.data.createdCount).toBe(1);
    const row = await db("passengers").where({ external_id: "B1" }).first();
    const view = await get(`/api/passengers/${row.id}/transport`);
    expect(view.body.data.current).toMatchObject({ validFrom: LOCAL_TODAY });
  });
});
