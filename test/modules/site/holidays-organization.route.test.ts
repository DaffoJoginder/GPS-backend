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
  seedSite,
  seedUser,
} from "../../helpers/fixtures.js";

let db: Knex;
let orgId: string;
let siteA: string;
let siteB: string;
let admin: string;
let siteAdmin: string;
const app = () => createApp({ db, geocoder: new FakeGeocoder() });

beforeAll(async () => {
  db = await openTestDb();
});
beforeEach(async () => {
  orgId = await seedOrg(db, "alpha", {
    contact_email: "office@alpha.test",
  });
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
  admin = (await login(app(), "alpha", "admin@alpha.test")).accessToken;
  siteAdmin = (await login(app(), "alpha", "site@alpha.test")).accessToken;
});
afterEach(() => cleanDb(db));
afterAll(() => closeTestDb(db));

const get = (token: string, path: string) =>
  request(app()).get(path).set(bearer(token));
const send = (
  method: "post" | "patch" | "delete",
  token: string,
  path: string,
  body?: object,
) => request(app())[method](path).set(bearer(token)).send(body);

describe("site holidays", () => {
  it("adds, lists in date order and removes holidays; one per date", async () => {
    const path = `/api/sites/${siteA}/holidays`;
    const later = await send("post", siteAdmin, path, {
      date: "2026-12-25",
      name: "Christmas",
    });
    expect(later.status).toBe(201);
    expect(later.body.data).toMatchObject({
      date: "2026-12-25",
      name: "Christmas",
      suspendsTransport: true,
    });
    await send("post", siteAdmin, path, {
      date: "2026-12-01",
      suspendsTransport: false,
    });
    const dup = await send("post", siteAdmin, path, { date: "2026-12-25" });
    expect(dup.status).toBe(409);
    expect(dup.body.error.messageKey).toBe("site.holidayDateTaken");
    expect(
      (await send("post", siteAdmin, path, { date: "25/12/2026" })).status,
    ).toBe(400);

    const list = await get(siteAdmin, path);
    expect(list.body.data.map((h: { date: string }) => h.date)).toEqual([
      "2026-12-01",
      "2026-12-25",
    ]);
    // The same date at another site is fine.
    expect(
      (
        await send("post", admin, `/api/sites/${siteB}/holidays`, {
          date: "2026-12-25",
        })
      ).status,
    ).toBe(201);

    const del = await send(
      "delete",
      siteAdmin,
      `${path}/${later.body.data.id}`,
    );
    expect(del.status).toBe(204);
    const again = await send(
      "delete",
      siteAdmin,
      `${path}/${later.body.data.id}`,
    );
    expect(again.status).toBe(404);
    expect(again.body.error.messageKey).toBe("site.holidayNotFound");
  });

  it("keeps holidays inside site scope and the organisation", async () => {
    const [holiday] = await db("site_holidays")
      .insert({ organization_id: orgId, site_id: siteB, date: "2026-12-25" })
      .returning("id");
    expect((await get(siteAdmin, `/api/sites/${siteB}/holidays`)).status).toBe(
      403,
    );
    // A holiday id under the wrong site is not found.
    expect(
      (
        await send(
          "delete",
          admin,
          `/api/sites/${siteA}/holidays/${holiday.id}`,
        )
      ).status,
    ).toBe(404);
    const beta = await seedOrg(db, "beta");
    await seedUser(db, beta, {
      email: "admin@beta.test",
      roles: [{ role: "org_admin" }],
    });
    const outsider = (await login(app(), "beta", "admin@beta.test"))
      .accessToken;
    expect((await get(outsider, `/api/sites/${siteB}/holidays`)).status).toBe(
      404,
    );
  });
});

describe("/api/organization", () => {
  it("shows the profile with complete default settings", async () => {
    const res = await get(admin, "/api/organization");
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      id: orgId,
      slug: "alpha",
      name: "Org alpha",
      industry: "SCHOOL",
      timezone: "Asia/Kolkata",
      logoUrl: null,
      logoFileId: null,
      contactEmail: "office@alpha.test",
      contactPhone: null,
      defaultSettings: {
        overspeedLimitKmh: 60,
        notificationDefaults: {
          emailEnabled: true,
          smsEnabled: true,
          pushEnabled: true,
        },
        showDriverPhone: false,
      },
    });
  });

  it("updates profile and defaults, which sites then inherit", async () => {
    const res = await send("patch", admin, "/api/organization", {
      name: "Alpha Schools",
      timezone: "Asia/Dubai",
      logoUrl: "https://cdn.alpha.test/logo.png",
      contactPhone: "+971 50 000 0000",
      defaultSettings: {
        overspeedLimitKmh: 45,
        notificationDefaults: { pushEnabled: false },
        showDriverPhone: true,
      },
    });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      name: "Alpha Schools",
      timezone: "Asia/Dubai",
      contactPhone: "+971500000000",
      defaultSettings: {
        overspeedLimitKmh: 45,
        notificationDefaults: {
          emailEnabled: true,
          smsEnabled: true,
          pushEnabled: false,
        },
        showDriverPhone: true,
      },
    });
    const site = await get(admin, `/api/sites/${siteA}`);
    expect(site.body.data.effectiveSettings).toMatchObject({
      overspeedLimitKmh: 45,
      showDriverPhone: true,
    });
    for (const bad of [
      { logoUrl: "http://insecure.test/logo.png" },
      { timezone: "Nowhere/City" },
      { defaultSettings: { overspeedLimitKmh: 0 } },
      { name: "" },
    ]) {
      expect(
        (await send("patch", admin, "/api/organization", bad)).status,
      ).toBe(400);
    }
  });

  it("needs org_settings.manage (site admins don't hold it)", async () => {
    expect((await get(siteAdmin, "/api/organization")).status).toBe(403);
    expect(
      (await send("patch", siteAdmin, "/api/organization", { name: "X" }))
        .status,
    ).toBe(403);
  });
});
