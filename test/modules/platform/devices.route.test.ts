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
import {
  bearer,
  login,
  platformLogin,
  seedDevice,
  seedOrg,
  seedPlatformUser,
  seedUser,
} from "../../helpers/fixtures.js";

let db: Knex;
let ops: string;
let orgId: string;
const directory = {
  markKnown: vi.fn<DeviceDirectory["markKnown"]>(),
  forget: vi.fn<DeviceDirectory["forget"]>(),
  mapVehicle: vi.fn<DeviceDirectory["mapVehicle"]>(),
  unmapVehicle: vi.fn<DeviceDirectory["unmapVehicle"]>(),
  announce: vi.fn<DeviceDirectory["announce"]>(),
};
const app = () => createApp({ db, deviceDirectory: directory });

const IMEI = (n: number) => `86${String(n).padStart(13, "0")}`;

beforeAll(async () => {
  db = await openTestDb();
});
beforeEach(async () => {
  directory.markKnown.mockReset().mockResolvedValue(undefined);
  directory.forget.mockReset().mockResolvedValue(undefined);
  directory.announce.mockReset().mockResolvedValue(undefined);
  await seedPlatformUser(db, "ops@bustrack.test", {
    role: "OPS",
    permissions: ["platform.device.manage"],
  });
  ops = (await platformLogin(app(), "ops@bustrack.test")).accessToken;
  orgId = await seedOrg(db, "alpha");
});
afterEach(() => cleanDb(db));
afterAll(() => closeTestDb(db));

const post = (path: string, body?: object) =>
  request(app())
    .post(`/api/platform/devices${path}`)
    .set(bearer(ops))
    .send(body);

describe("adding devices", () => {
  it("adds one device in stock, with the protocol's default model", async () => {
    const res = await post("", { imei: IMEI(1), protocol: "ZHONGXUN" });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      imei: IMEI(1),
      protocol: "ZHONGXUN",
      model: "A50",
      status: "IN_STOCK",
      organizationId: null,
    });
    // In stock is not known to the gateway yet.
    expect(directory.markKnown).not.toHaveBeenCalled();

    const dup = await post("", { imei: IMEI(1), protocol: "GT06N" });
    expect(dup.status).toBe(409);
    expect(dup.body.error.messageKey).toBe("platform.deviceImeiTaken");
    expect((await post("", { imei: "123", protocol: "GT06N" })).status).toBe(
      400,
    );
    expect(
      (await post("", { imei: IMEI(2), protocol: "TELTONIKA" })).status,
    ).toBe(400);
  });

  it("bulk-adds the valid rows and reports each rejected one", async () => {
    await seedDevice(db, IMEI(9));
    const res = await post("/bulk", {
      devices: [
        { imei: IMEI(1), protocol: "gt06n", simNumber: "8991" },
        { imei: "12345", protocol: "GT06N" },
        { imei: IMEI(2), protocol: "UNKNOWN" },
        { imei: IMEI(1), protocol: "G17" },
        { imei: IMEI(9), protocol: "G17" },
        { imei: IMEI(3), protocol: "G17", model: "G17-wired" },
      ],
    });
    expect(res.status).toBe(200);
    expect(
      res.body.data.created.map((d: { imei: string }) => d.imei).sort(),
    ).toEqual([IMEI(1), IMEI(3)]);
    expect(res.body.data.errors).toEqual([
      { index: 1, imei: "12345", messageKey: "platform.deviceImeiInvalid" },
      { index: 2, imei: IMEI(2), messageKey: "platform.invalidRequest" },
      {
        index: 3,
        imei: IMEI(1),
        messageKey: "platform.deviceDuplicateInBatch",
      },
      { index: 4, imei: IMEI(9), messageKey: "platform.deviceImeiTaken" },
    ]);
  });
});

describe("listing devices", () => {
  it("filters by status, organisation and IMEI search, with the org name", async () => {
    await seedDevice(db, IMEI(1));
    await seedDevice(db, IMEI(2), {
      status: "ALLOCATED",
      organization_id: orgId,
    });
    const allocated = await request(app())
      .get(`/api/platform/devices?status=ALLOCATED&organizationId=${orgId}`)
      .set(bearer(ops));
    expect(allocated.body.data).toHaveLength(1);
    expect(allocated.body.data[0]).toMatchObject({
      imei: IMEI(2),
      organizationName: "Org alpha",
    });
    const searched = await request(app())
      .get(`/api/platform/devices?search=${IMEI(1).slice(-4)}`)
      .set(bearer(ops));
    expect(searched.body.meta.total).toBe(1);
  });
});

describe("allocation", () => {
  it("allocates in-stock devices to an organisation and tells the gateway directory", async () => {
    const a = await seedDevice(db, IMEI(1));
    const b = await seedDevice(db, IMEI(2));

    const res = await post("/allocate", {
      organizationId: orgId,
      deviceIds: [a, b],
    });

    expect(res.status).toBe(200);
    expect(res.body.data.map((d: { status: string }) => d.status)).toEqual([
      "ALLOCATED",
      "ALLOCATED",
    ]);
    expect(directory.markKnown).toHaveBeenCalledWith(
      expect.arrayContaining([IMEI(1), IMEI(2)]),
    );
    expect(directory.announce).toHaveBeenCalledWith(
      expect.arrayContaining([IMEI(1), IMEI(2)]),
    );
  });

  it("announces an allocation only after it is committed", async () => {
    const id = await seedDevice(db, IMEI(1));
    let status: string | undefined;
    directory.announce.mockImplementation(async () => {
      status = (await db("devices").where({ id }).first()).status;
    });
    await post("/allocate", { organizationId: orgId, deviceIds: [id] });
    expect(status).toBe("ALLOCATED");
  });

  it("never allocates a device twice: the whole batch fails and nothing moves", async () => {
    const other = await seedOrg(db, "beta");
    const taken = await seedDevice(db, IMEI(1), {
      status: "ALLOCATED",
      organization_id: other,
    });
    const free = await seedDevice(db, IMEI(2));

    const res = await post("/allocate", {
      organizationId: orgId,
      deviceIds: [free, taken],
    });

    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({
      messageKey: "platform.deviceNotInStock",
      deviceIds: [taken],
    });
    expect((await db("devices").where({ id: free }).first()).status).toBe(
      "IN_STOCK",
    );
    expect(
      (await db("devices").where({ id: taken }).first()).organization_id,
    ).toBe(other);
    expect(directory.markKnown).not.toHaveBeenCalled();
  });

  it("allocates each device once under concurrent requests", async () => {
    const id = await seedDevice(db, IMEI(1));
    const beta = await seedOrg(db, "beta");
    const results = await Promise.all([
      post("/allocate", { organizationId: orgId, deviceIds: [id] }),
      post("/allocate", { organizationId: beta, deviceIds: [id] }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  });

  it("rolls the allocation back when the gateway directory fails", async () => {
    const id = await seedDevice(db, IMEI(1));
    directory.markKnown.mockRejectedValueOnce(new Error("valkey down"));
    const res = await post("/allocate", {
      organizationId: orgId,
      deviceIds: [id],
    });
    expect(res.status).toBe(500);
    expect((await db("devices").where({ id }).first()).status).toBe("IN_STOCK");
  });

  it("refuses unknown devices and organisations that can't use them", async () => {
    const id = await seedDevice(db, IMEI(1));
    expect(
      (
        await post("/allocate", {
          organizationId: orgId,
          deviceIds: [crypto.randomUUID()],
        })
      ).body.error.messageKey,
    ).toBe("platform.deviceNotFound");
    expect(
      (
        await post("/allocate", {
          organizationId: crypto.randomUUID(),
          deviceIds: [id],
        })
      ).body.error.messageKey,
    ).toBe("platform.orgNotFound");
    const suspended = await seedOrg(db, "gone", { status: "SUSPENDED" });
    expect(
      (await post("/allocate", { organizationId: suspended, deviceIds: [id] }))
        .body.error.messageKey,
    ).toBe("platform.orgNotActive");
  });
});

describe("deallocation", () => {
  it("returns an allocated device to stock and removes it from the gateway directory", async () => {
    const id = await seedDevice(db, IMEI(1), {
      status: "ALLOCATED",
      organization_id: orgId,
    });
    const res = await post(`/${id}/deallocate`);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      status: "IN_STOCK",
      organizationId: null,
    });
    expect(directory.forget).toHaveBeenCalledWith([IMEI(1)]);
    // A second return finds nothing to return.
    const again = await post(`/${id}/deallocate`);
    expect(again.status).toBe(409);
    expect(again.body.error.messageKey).toBe("platform.deviceNotAllocated");
  });

  it("refuses an installed device and an unknown one", async () => {
    const id = await seedDevice(db, IMEI(1), {
      status: "INSTALLED",
      organization_id: orgId,
    });
    const res = await post(`/${id}/deallocate`);
    expect(res.status).toBe(409);
    expect(res.body.error.messageKey).toBe("platform.deviceInstalled");
    expect(directory.forget).not.toHaveBeenCalled();
    expect((await post(`/${crypto.randomUUID()}/deallocate`)).status).toBe(404);
  });
});

describe("authorisation", () => {
  it("refuses tenant tokens and platform staff without platform.device.manage", async () => {
    await seedUser(db, orgId, {
      email: "o@alpha.test",
      roles: [{ role: "org_admin" }],
    });
    const tenant = (await login(app(), "alpha", "o@alpha.test")).accessToken;
    await seedPlatformUser(db, "fin@bustrack.test", {
      role: "FINANCE",
      permissions: ["platform.billing.manage"],
    });
    const fin = (await platformLogin(app(), "fin@bustrack.test")).accessToken;
    for (const [token, key] of [
      [tenant, "auth.wrongAudience"],
      [fin, "auth.forbidden"],
    ]) {
      for (const [method, path] of [
        ["get", "/api/platform/devices"],
        ["post", "/api/platform/devices"],
        ["post", "/api/platform/devices/bulk"],
        ["post", "/api/platform/devices/allocate"],
        ["post", `/api/platform/devices/${crypto.randomUUID()}/deallocate`],
      ] as const) {
        const res = await request(app())[method](path).set(bearer(token));
        expect(res.status).toBe(403);
        expect(res.body.error.messageKey).toBe(key);
      }
    }
  });
});
