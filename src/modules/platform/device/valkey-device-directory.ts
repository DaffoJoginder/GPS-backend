import type { Redis, RedisKeys } from "../../../core/redis/index.js";
import type { DevicesRepository } from "./device.repository.js";
import type { DeviceDirectory } from "./device-directory.js";

/**
 * The gateway allow-list and IMEI → vehicle map in Valkey
 * (`bustrack:known:imei:{imei}`, `bustrack:imei:vehicle:{imei}`, the keys
 * GPS-ProtocolServer's `RedisImeiDirectory` reads). `announce` publishes
 * IMEIs on `bustrack:directory` so telemetry workers drop their cached
 * device → vehicle mapping; it is separate from the writes so callers can
 * send it after commit (see withDirectoryChanges). Writes are idempotent; an
 * error throws, so the device transaction that called it rolls back.
 */
export class ValkeyDeviceDirectory implements DeviceDirectory {
  constructor(
    private readonly redis: Redis,
    private readonly keys: RedisKeys,
  ) {}

  async markKnown(imeis: string[]): Promise<void> {
    if (imeis.length === 0) return;
    const multi = this.redis.multi();
    for (const imei of imeis) multi.set(this.keys.knownImei(imei), "1");
    await exec(multi);
  }

  async forget(imeis: string[]): Promise<void> {
    if (imeis.length === 0) return;
    const multi = this.redis.multi();
    for (const imei of imeis) {
      multi.del(this.keys.knownImei(imei), this.keys.imeiVehicle(imei));
    }
    await exec(multi);
  }

  async mapVehicle(imei: string, vehicleId: string): Promise<void> {
    await exec(
      this.redis
        .multi()
        .set(this.keys.imeiVehicle(imei), vehicleId)
        .set(this.keys.knownImei(imei), "1"),
    );
  }

  async unmapVehicle(imei: string): Promise<void> {
    await this.redis.del(this.keys.imeiVehicle(imei));
  }

  async announce(imeis: string[]): Promise<void> {
    if (imeis.length === 0) return;
    const multi = this.redis.multi();
    for (const imei of imeis) multi.publish(this.keys.directoryChannel, imei);
    await exec(multi);
  }
}

async function exec(multi: ReturnType<Redis["multi"]>): Promise<void> {
  const results = await multi.exec();
  const failed = results?.find(([err]) => err);
  if (!results || failed) {
    throw failed?.[0] ?? new Error("valkey transaction aborted");
  }
}

export interface DirectorySyncResult {
  known: number;
  mapped: number;
  removed: number;
}

/**
 * Rebuilds the Valkey directory from Postgres (the source of truth): sets the
 * keys of every allocated/installed device and its open install, and deletes
 * stale ones (returned devices, uninstalled trackers, a mapping to another
 * vehicle). Safe to run any time and on several instances; after a Valkey
 * flush it restores what ALLOW_UNKNOWN_IMEI=false needs (review: a flush used
 * to reject every device, and returned devices kept their key forever).
 */
export async function syncDeviceDirectory(
  devices: DevicesRepository,
  redis: Redis,
  keys: RedisKeys,
): Promise<DirectorySyncResult> {
  const rows = await devices.directorySnapshot();
  const known = new Set(rows.map((row) => keys.knownImei(row.imei)));
  const mapped = new Map(
    rows
      .filter((row) => row.vehicle_id)
      .map((row) => [keys.imeiVehicle(row.imei), row.vehicle_id as string]),
  );

  let removed = 0;
  for (const pattern of [keys.knownImeiPattern, keys.imeiVehiclePattern]) {
    let cursor = "0";
    do {
      const [next, found] = await redis.scan(
        cursor,
        "MATCH",
        pattern,
        "COUNT",
        500,
      );
      cursor = next;
      const stale = found.filter((key) => !known.has(key) && !mapped.has(key));
      if (stale.length > 0) {
        removed += await redis.del(...stale);
      }
    } while (cursor !== "0");
  }

  const entries: [string, string][] = [...known].map((key) => [key, "1"]);
  entries.push(...mapped);
  for (let i = 0; i < entries.length; i += 500) {
    const multi = redis.multi();
    for (const [key, value] of entries.slice(i, i + 500)) multi.set(key, value);
    await exec(multi);
  }
  if (rows.length > 0) await redis.publish(keys.directoryChannel, "*");
  return { known: known.size, mapped: mapped.size, removed };
}
