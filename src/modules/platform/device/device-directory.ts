import { getLogger } from "../../../core/logger/index.js";

/**
 * Port to the GPS gateway's device allow-list. The gateway (GPS-ProtocolServer,
 * `session/imei-directory.ts`) accepts a tracker only when the Valkey key
 * `bustrack:known:imei:{imei}` (or `bustrack:imei:vehicle:{imei}`) exists, if
 * it runs with ALLOW_UNKNOWN_IMEI=false.
 *
 * A device is "known" exactly while it belongs to an organisation: the device
 * service calls `markKnown` when it allocates devices and `forget` when one
 * goes back to stock — the old code never removed the key on deallocation, so
 * a returned tracker kept streaming. Both run inside the database transaction
 * that changes the device, so a failing directory rolls the change back.
 * Implementations must be idempotent (a retry repeats the call).
 *
 * The fleet module maps an installed tracker to its vehicle
 * (`bustrack:imei:vehicle:{imei}` → vehicle id, read by the telemetry worker
 * and the gateway): `mapVehicle` on install, `unmapVehicle` on uninstall,
 * also inside the install/uninstall transaction. Uninstalling keeps the
 * device known — it is still allocated to the organisation.
 *
 * ValkeyDeviceDirectory (valkey-device-directory.ts) is the real one, used
 * by server.ts; LogDeviceDirectory only logs (createApp's default for tests
 * and scripts). syncDeviceDirectory rebuilds the keys from Postgres.
 */
export interface DeviceDirectory {
  markKnown(imeis: string[]): Promise<void>;
  forget(imeis: string[]): Promise<void>;
  mapVehicle(imei: string, vehicleId: string): Promise<void>;
  unmapVehicle(imei: string): Promise<void>;
}

/** Logs at debug instead of writing to Valkey (IMEIs are device identifiers, not for info logs). */
export class LogDeviceDirectory implements DeviceDirectory {
  async markKnown(imeis: string[]): Promise<void> {
    getLogger().debug({ imeis }, "device directory: mark known");
  }

  async forget(imeis: string[]): Promise<void> {
    getLogger().debug({ imeis }, "device directory: forget");
  }

  async mapVehicle(imei: string, vehicleId: string): Promise<void> {
    getLogger().debug({ imei, vehicleId }, "device directory: map vehicle");
  }

  async unmapVehicle(imei: string): Promise<void> {
    getLogger().debug({ imei }, "device directory: unmap vehicle");
  }
}
