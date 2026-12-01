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
import type { DeviceDirectory } from "../../../src/modules/platform/index.js";
import { cleanDb, closeTestDb, openTestDb } from "../../helpers/db.js";
import { FakeGeocoder } from "../../helpers/fake-geocoder.js";
import {
  bearer,
  login,
  platformLogin,
  seedDevice,
  seedOrg,
  seedPlatformUser,
  seedSite,
  seedUser,
  seedVehicle,
} from "../../helpers/fixtures.js";

let db: Knex;
let orgId: string;
let siteA: string;
let siteB: string;
let admin: string;
let siteAdmin: string;
let busA: string;
let busB: string;
const directory = {
  markKnown: vi.fn<DeviceDirectory["markKnown"]>(),
  forget: vi.fn<DeviceDirectory["forget"]>(),
  mapVehicle: vi.fn<DeviceDirectory["mapVehicle"]>(),
  unmapVehicle: vi.fn<DeviceDirectory["unmapVehicle"]>(),
  announce: vi.fn<DeviceDirectory["announce"]>(),
};
const app = () =>
  createApp({ db, deviceDirectory: directory, geocoder: new FakeGeocoder() });
const IMEI = (n: number) => `86${String(n).padStart(13, "0")}`;

beforeAll(async () => {
  db = await openTestDb();
});
beforeEach(async () => {
  for (const fn of Object.values(directory)) {
    fn.mockReset().mockResolvedValue(undefined);
  }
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
  admin = (await login(app(), "alpha", "admin@alpha.test")).accessToken;
  siteAdmin = (await login(app(), "alpha", "site@alpha.test")).accessToken;
  busA = await seedVehicle(db, orgId, "KA01A1", { site_id: siteA });
  busB = await seedVehicle(db, orgId, "KA01B1", { site_id: siteB });
});
afterEach(() => cleanDb(db));
afterAll(() => closeTestDb(db));

const allocated = (n: number, org = orgId) =>
  seedDevice(db, IMEI(n), { status: "ALLOCATED", organization_id: org });
const install = (token: string, vehicleId: string, deviceId: string) =>
  request(app())
    .post(`/api/vehicles/${vehicleId}/device`)
    .set(bearer(token))
    .send({ deviceId });
const uninstall = (token: string, vehicleId: string) =>
  request(app()).delete(`/api/vehicles/${vehicleId}/device`).set(bearer(token));
const get = (token: string, path: string) =>
  request(app()).get(path).set(bearer(token));

describe("installing a device", () => {
  it("installs an allocated device, maps its IMEI to the vehicle and records history", async () => {
    const device = await allocated(1);
    const res = await install(siteAdmin, busA, device);
    expect(res.status).toBe(200);
    expect(res.body.data.device).toMatchObject({ id: device, imei: IMEI(1) });
    expect((await db("devices").where({ id: device }).first()).status).toBe(
      "INSTALLED",
    );
    expect(directory.mapVehicle).toHaveBeenCalledWith(IMEI(1), busA);
    expect(directory.announce).toHaveBeenCalledWith([IMEI(1)]);

    const history = await get(siteAdmin, `/api/vehicles/${busA}/devices`);
    expect(history.body.data).toEqual([
      expect.objectContaining({
        deviceId: device,
        imei: IMEI(1),
        removedAt: null,
      }),
    ]);
  });

  it("refuses a second device on the vehicle and a device already on another vehicle", async () => {
    const d1 = await allocated(1);
    const d2 = await allocated(2);
    await install(admin, busA, d1);
    const second = await install(admin, busA, d2);
    expect(second.status).toBe(409);
    expect(second.body.error.messageKey).toBe("fleet.vehicleHasDevice");
    const elsewhere = await install(admin, busB, d1);
    expect(elsewhere.status).toBe(409);
    expect(elsewhere.body.error.messageKey).toBe("fleet.deviceInstalled");
  });

  it("refuses devices that aren't the organisation's free devices", async () => {
    const stock = await seedDevice(db, IMEI(1));
    const foreign = await allocated(2, await seedOrg(db, "beta"));
    const faulty = await seedDevice(db, IMEI(3), {
      status: "FAULTY",
      organization_id: orgId,
    });
    for (const id of [stock, foreign]) {
      const res = await install(admin, busA, id);
      expect(res.status).toBe(404);
      expect(res.body.error.messageKey).toBe("fleet.deviceNotFound");
    }
    const res = await install(admin, busA, faulty);
    expect(res.status).toBe(409);
    expect(res.body.error.messageKey).toBe("fleet.deviceNotAvailable");
    expect(directory.mapVehicle).not.toHaveBeenCalled();
  });

  it("keeps a SITE-scoped admin to vehicles at their sites", async () => {
    const res = await install(siteAdmin, busB, await allocated(1));
    expect(res.status).toBe(403);
    expect(res.body.error.messageKey).toBe("access.scopeOutOfBounds");
  });

  it("lets only one of two concurrent installs of the same device win", async () => {
    const device = await allocated(1);
    const results = await Promise.all([
      install(admin, busA, device),
      install(admin, busB, device),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(
      await db("vehicle_devices")
        .where({ device_id: device })
        .whereNull("removed_at"),
    ).toHaveLength(1);
    expect(directory.mapVehicle).toHaveBeenCalledTimes(1);
  });

  it("lets only one of two concurrent installs on the same vehicle win", async () => {
    const [d1, d2] = [await allocated(1), await allocated(2)];
    const results = await Promise.all([
      install(admin, busA, d1),
      install(admin, busA, d2),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    const statuses = (await db("devices").whereIn("id", [d1, d2])).map(
      (d: { status: string }) => d.status,
    );
    expect(statuses.sort()).toEqual(["ALLOCATED", "INSTALLED"]);
  });

  it("rolls the install back when the gateway directory fails", async () => {
    directory.mapVehicle.mockRejectedValueOnce(new Error("valkey down"));
    const device = await allocated(1);
    expect((await install(admin, busA, device)).status).toBe(500);
    expect((await db("devices").where({ id: device }).first()).status).toBe(
      "ALLOCATED",
    );
    expect(await db("vehicle_devices")).toEqual([]);
    expect(directory.announce).not.toHaveBeenCalled();
  });

  it("tells telemetry workers only once the install is committed", async () => {
    // A worker reloads the mapping from Postgres when it hears the IMEI, so
    // the install must already be visible to other connections by then.
    let visible: unknown[] | undefined;
    directory.announce.mockImplementation(async () => {
      visible = await db("vehicle_devices").whereNull("removed_at");
    });
    const device = await allocated(1);
    expect((await install(admin, busA, device)).status).toBe(200);
    expect(visible).toHaveLength(1);
    expect(directory.mapVehicle.mock.invocationCallOrder[0]).toBeLessThan(
      directory.announce.mock.invocationCallOrder[0],
    );

    visible = undefined;
    expect((await uninstall(admin, busA)).status).toBe(200);
    expect(visible).toEqual([]);
  });
});

describe("uninstalling a device", () => {
  it("closes the install, frees the device and removes the IMEI mapping (device stays known)", async () => {
    const device = await allocated(1);
    await install(admin, busA, device);
    const res = await uninstall(siteAdmin, busA);
    expect(res.status).toBe(200);
    expect(res.body.data.device).toBeNull();
    expect((await db("devices").where({ id: device }).first()).status).toBe(
      "ALLOCATED",
    );
    expect(directory.unmapVehicle).toHaveBeenCalledWith(IMEI(1));
    expect(directory.forget).not.toHaveBeenCalled();
    const again = await uninstall(siteAdmin, busA);
    expect(again.status).toBe(409);
    expect(again.body.error.messageKey).toBe("fleet.vehicleNoDevice");

    // Reinstall on the other vehicle; history keeps both periods.
    expect((await install(admin, busB, device)).status).toBe(200);
    const history = await get(admin, `/api/vehicles/${busA}/devices`);
    expect(history.body.data[0].removedAt).not.toBeNull();
  });

  it("blocks deleting a vehicle with a device and returning an installed device to stock", async () => {
    const device = await allocated(1);
    await install(admin, busA, device);
    const del = await request(app())
      .delete(`/api/vehicles/${busA}`)
      .set(bearer(admin));
    expect(del.status).toBe(409);
    expect(del.body.error.messageKey).toBe("fleet.vehicleHasDevice");

    await seedPlatformUser(db, "ops@bustrack.test");
    const ops = (await platformLogin(app(), "ops@bustrack.test")).accessToken;
    const back = await request(app())
      .post(`/api/platform/devices/${device}/deallocate`)
      .set(bearer(ops));
    expect(back.status).toBe(409);
    expect(back.body.error.messageKey).toBe("platform.deviceInstalled");
  });
});

describe("GET /api/devices", () => {
  it("lists the organisation's devices with their vehicle; a SITE-scoped admin sees free ones and their sites' installs", async () => {
    const free = await allocated(1);
    const onA = await allocated(2);
    const onB = await allocated(3);
    await allocated(4, await seedOrg(db, "beta"));
    await seedDevice(db, IMEI(5));
    await install(admin, busA, onA);
    await install(admin, busB, onB);

    const all = await get(admin, "/api/devices");
    expect(all.status).toBe(200);
    expect(all.body.data.map((d: { id: string }) => d.id)).toEqual([
      free,
      onA,
      onB,
    ]);
    expect(all.body.data[1]).toMatchObject({
      status: "INSTALLED",
      vehicle: { id: busA, registrationNumber: "KA01A1" },
    });
    const freeOnly = await get(admin, "/api/devices?status=ALLOCATED");
    expect(freeOnly.body.data.map((d: { id: string }) => d.id)).toEqual([free]);

    const scoped = await get(siteAdmin, "/api/devices");
    expect(scoped.body.data.map((d: { id: string }) => d.id)).toEqual([
      free,
      onA,
    ]);
  });
});
