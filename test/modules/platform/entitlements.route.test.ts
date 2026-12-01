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
import {
  bearer,
  login,
  roleId,
  seedOrg,
  seedPlan,
  seedUser,
  subscribe,
} from "../../helpers/fixtures.js";

let db: Knex;
let orgId: string;
const app = () => createApp({ db });

beforeAll(async () => {
  db = await openTestDb();
});
beforeEach(async () => {
  orgId = await seedOrg(db, "alpha");
  await seedUser(db, orgId, {
    email: "o@alpha.test",
    persona: "org_admin",
    roles: [{ role: "org_admin" }],
  });
});
afterEach(() => cleanDb(db));
afterAll(() => closeTestDb(db));

async function me() {
  const token = (await login(app(), "alpha", "o@alpha.test")).accessToken;
  return (await request(app()).get("/api/auth/me").set(bearer(token))).body
    .data;
}

describe("plan and industry entitlements", () => {
  it("drops permissions whose feature the plan lacks", async () => {
    expect((await me()).permissions).toContain("attendance.mark");
    await subscribe(
      db,
      orgId,
      await seedPlan(db, { feature_keys: ["LIVE_TRACKING"] }),
    );
    const { permissions } = await me();
    expect(permissions).toContain("tracking.live");
    expect(permissions).not.toContain("attendance.mark");
    expect(permissions).not.toContain("alert.view");
    expect(permissions).toContain("user.manage");
  });

  it("drops permissions of disabled modules and reports the enabled modules on /me", async () => {
    await db("organizations")
      .where({ id: orgId })
      .update({ enabled_modules: ["sites", "fleet", "transport"] });
    const data = await me();
    expect(data.organization.enabledModules).toEqual([
      "sites",
      "fleet",
      "transport",
    ]);
    expect(data.permissions).toContain("vehicle.view");
    expect(data.permissions).not.toContain("passenger.view");
    expect(data.permissions).not.toContain("tracking.live");
  });

  it("caps invites at the plan's user limit, not counting parents", async () => {
    await subscribe(db, orgId, await seedPlan(db, { max_users: 2 }));
    await seedUser(db, orgId, {
      phone: "+919800000009",
      email: null,
      persona: "rider",
    });
    const token = (await login(app(), "alpha", "o@alpha.test")).accessToken;
    const driver = await roleId(db, "driver");
    const invite = (email: string) =>
      request(app())
        .post("/api/users")
        .set(bearer(token))
        .send({
          name: "New",
          email,
          roleAssignments: [{ roleId: driver, scope: "ORG" }],
        });

    expect((await invite("one@alpha.test")).status).toBe(201);
    const over = await invite("two@alpha.test");
    expect(over.status).toBe(409);
    expect(over.body.error).toMatchObject({
      messageKey: "access.planUserLimit",
      limit: 2,
    });
  });

  it("counts reactivation against the user limit", async () => {
    await subscribe(db, orgId, await seedPlan(db, { max_users: 1 }));
    const inactive = await seedUser(db, orgId, {
      email: "gone@alpha.test",
      status: "INACTIVE",
    });
    const token = (await login(app(), "alpha", "o@alpha.test")).accessToken;
    const res = await request(app())
      .post(`/api/users/${inactive}/status`)
      .set(bearer(token))
      .send({ action: "ACTIVATE" });
    expect(res.status).toBe(409);
    expect(res.body.error.messageKey).toBe("access.planUserLimit");
  });
});
