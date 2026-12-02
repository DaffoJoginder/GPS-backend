import { randomUUID } from "node:crypto";
import type { Knex } from "knex";
import request from "supertest";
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
import {
  bearer,
  login,
  seedFile,
  seedOrg,
  seedPassenger,
  seedSite,
  seedStaff,
  seedUser,
} from "../../helpers/fixtures.js";

let db: Knex;
let orgId: string;
let betaId: string;
let passengerId: string;
let staffId: string;
const tokens: Record<string, string> = {};
const app = () => createApp({ db });
const patch = (who: string, path: string, body: object) =>
  request(app()).patch(path).set(bearer(tokens[who])).send(body);
const get = (who: string, path: string) =>
  request(app()).get(path).set(bearer(tokens[who]));

beforeAll(async () => {
  db = await openTestDb();
});
beforeEach(async () => {
  orgId = await seedOrg(db, "alpha");
  betaId = await seedOrg(db, "beta");
  const site = await seedSite(db, orgId, "A");
  passengerId = await seedPassenger(db, orgId, site, "P1");
  staffId = await seedStaff(db, orgId, "+919800000001");
  await seedUser(db, orgId, {
    email: "admin@alpha.test",
    roles: [{ role: "org_admin" }],
  });
  await seedUser(db, orgId, {
    email: "driver@alpha.test",
    roles: [{ role: "driver" }],
  });
  tokens.admin = (await login(app(), "alpha", "admin@alpha.test")).accessToken;
  tokens.driver = (
    await login(app(), "alpha", "driver@alpha.test")
  ).accessToken;
});
afterEach(() => cleanDb(db));
afterAll(() => closeTestDb(db));

const cases = [
  {
    name: "passenger photo",
    purpose: "PASSENGER_PHOTO" as const,
    field: "photoFileId",
    path: () => `/api/passengers/${passengerId}`,
  },
  {
    name: "staff photo",
    purpose: "STAFF_PHOTO" as const,
    field: "photoFileId",
    path: () => `/api/staff/${staffId}`,
  },
  {
    name: "organisation logo",
    purpose: "ORG_LOGO" as const,
    field: "logoFileId",
    path: () => "/api/organization",
  },
];

describe.each(cases)("$name", ({ purpose, field, path }) => {
  it("sets and clears an uploaded file of the right purpose in the caller's organisation", async () => {
    const fileId = await seedFile(db, orgId, purpose);
    const set = await patch("admin", path(), { [field]: fileId });
    expect(set.status).toBe(200);
    expect(set.body.data[field]).toBe(fileId);
    expect((await get("admin", path())).body.data[field]).toBe(fileId);

    const cleared = await patch("admin", path(), { [field]: null });
    expect(cleared.status).toBe(200);
    expect(cleared.body.data[field]).toBeNull();
  });

  it("refuses another organisation's file, the wrong purpose, an unknown id, a non-uuid and callers without the manage permission", async () => {
    const foreign = await seedFile(db, betaId, purpose);
    const wrong = await seedFile(
      db,
      orgId,
      purpose === "ORG_LOGO" ? "STAFF_PHOTO" : "ORG_LOGO",
    );
    for (const id of [foreign, wrong, randomUUID()]) {
      const res = await patch("admin", path(), { [field]: id });
      expect(res.status).toBe(400);
      expect(res.body.error).toMatchObject({
        messageKey: "file.notFound",
        field,
      });
    }
    expect(
      (await patch("admin", path(), { [field]: "not-a-uuid" })).status,
    ).toBe(400);
    const own = await seedFile(db, orgId, purpose);
    expect((await patch("driver", path(), { [field]: own })).status).toBe(403);
  });

  it("clears the reference when the file is deleted", async () => {
    const fileId = await seedFile(db, orgId, purpose);
    await patch("admin", path(), { [field]: fileId });
    await db("files").where({ id: fileId }).del();
    expect((await get("admin", path())).body.data[field]).toBeNull();
  });
});

describe("list views and /me", () => {
  it("shows photoFileId in passenger and staff lists and logoFileId on /me", async () => {
    const photo = await seedFile(db, orgId, "PASSENGER_PHOTO");
    const staffPhoto = await seedFile(db, orgId, "STAFF_PHOTO");
    const logo = await seedFile(db, orgId, "ORG_LOGO");
    await db("passengers")
      .where({ id: passengerId })
      .update({ photo_file_id: photo });
    await db("staff_profiles")
      .where({ id: staffId })
      .update({ photo_file_id: staffPhoto });

    const me0 = await get("driver", "/api/auth/me");
    expect(me0.body.data.organization.logoFileId).toBeNull();
    await db("organizations")
      .where({ id: orgId })
      .update({ logo_file_id: logo });

    const passengers = await get("admin", "/api/passengers");
    expect(passengers.body.data[0].photoFileId).toBe(photo);
    const staff = await get("admin", "/api/staff");
    expect(staff.body.data[0].photoFileId).toBe(staffPhoto);
    const me = await get("driver", "/api/auth/me");
    expect(me.body.data.organization.logoFileId).toBe(logo);
  });
});
