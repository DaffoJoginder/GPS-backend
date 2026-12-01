import type { Knex } from "knex";
import type { Redis } from "ioredis";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";
import {
  DevicesRepository,
  syncDeviceDirectory,
  ValkeyDeviceDirectory,
} from "../../../src/modules/platform/index.js";
import { cleanDb, closeTestDb, openTestDb } from "../../helpers/db.js";
import { seedDevice, seedOrg } from "../../helpers/fixtures.js";
import { seedTrackedVehicle } from "../../helpers/tracking.js";
import { flushTestRedis, testKeys, testRedis } from "../../helpers/valkey.js";

let db: Knex;
let redis: Redis;
let directory: ValkeyDeviceDirectory;

beforeAll(async () => {
  db = await openTestDb();
  redis = testRedis();
});
beforeEach(async () => {
  await flushTestRedis(redis);
  directory = new ValkeyDeviceDirectory(redis, testKeys);
});
afterEach(() => cleanDb(db));
afterAll(async () => {
  await flushTestRedis(redis);
  redis.disconnect();
  await closeTestDb(db);
});

const keys = async () => (await redis.keys(`${"bustrack-test:"}*`)).sort();

describe("ValkeyDeviceDirectory", () => {
  it("writes and removes the keys the gateway reads, and announces changes", async () => {
    const sub = testRedis();
    const heard: string[] = [];
    sub.on("message", (_c: string, imei: string) => heard.push(imei));
    await sub.subscribe(testKeys.directoryChannel);

    await directory.markKnown(["356938035643809", "490154203237518"]);
    await directory.mapVehicle("356938035643809", "v-1");
    expect(await redis.get(testKeys.imeiVehicle("356938035643809"))).toBe(
      "v-1",
    );
    expect(await keys()).toEqual([
      "bustrack-test:imei:vehicle:356938035643809",
      "bustrack-test:known:imei:356938035643809",
      "bustrack-test:known:imei:490154203237518",
    ]);

    await directory.unmapVehicle("356938035643809");
    await directory.forget(["490154203237518"]);
    expect(await keys()).toEqual(["bustrack-test:known:imei:356938035643809"]);
    // Writes are silent; workers hear only the explicit after-commit announce.
    await new Promise((r) => setTimeout(r, 50));
    expect(heard).toEqual([]);
    await directory.announce(["356938035643809", "490154203237518"]);
    await new Promise((r) => setTimeout(r, 50));
    expect(heard).toEqual(["356938035643809", "490154203237518"]);
    sub.disconnect();
  });
});

describe("syncDeviceDirectory", () => {
  it("rebuilds a flushed directory from Postgres and removes stale keys", async () => {
    const orgId = await seedOrg(db, "alpha");
    const { vehicleId } = await seedTrackedVehicle(
      db,
      orgId,
      "356938035643809",
    );
    await seedDevice(db, "490154203237518", {
      status: "ALLOCATED",
      organization_id: orgId,
    });
    await seedDevice(db, "111111111111111"); // in stock
    await redis.set(testKeys.knownImei("111111111111111"), "1"); // returned, key left behind
    await redis.set(testKeys.imeiVehicle("490154203237518"), "old-vehicle");

    const result = await syncDeviceDirectory(
      new DevicesRepository(db),
      redis,
      testKeys,
    );

    expect(result).toEqual({ known: 2, mapped: 1, removed: 2 });
    expect(await keys()).toEqual([
      "bustrack-test:imei:vehicle:356938035643809",
      "bustrack-test:known:imei:356938035643809",
      "bustrack-test:known:imei:490154203237518",
    ]);
    expect(await redis.get(testKeys.imeiVehicle("356938035643809"))).toBe(
      vehicleId,
    );
  });
});
