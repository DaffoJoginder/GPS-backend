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
 * a returned tracker kept streaming.
 *
 * The fleet module maps an installed tracker to its vehicle
 * (`bustrack:imei:vehicle:{imei}` → vehicle id, read by the gateway):
 * `mapVehicle` on install, `unmapVehicle` on uninstall. Uninstalling keeps
 * the device known — it is still allocated to the organisation.
 *
 * Callers go through `withDirectoryChanges`: each write runs as the last step
 * of the database transaction that changes the device, so a failing
 * directory rolls the change back. `announce` (telemetry workers drop their
 * cached device → vehicle mapping and reload it from Postgres) runs only once
 * the transaction is over, so a worker never reloads uncommitted state.
 * Implementations must be idempotent (a retry repeats the call).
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
  /** Tells telemetry workers these IMEIs changed. Call only after the change is committed (or rolled back). */
  announce(imeis: string[]): Promise<void>;
}

/** Stages one directory write: `write` runs now, `undo` restores the previous keys if the transaction then fails. */
export type StageDirectoryWrite = (
  imeis: string[],
  write: () => Promise<void>,
  undo: () => Promise<void>,
) => Promise<void>;

/**
 * Runs `transaction`, which changes the directory through `stage` (as its
 * last step, so only the commit can fail after the write):
 * - a failing write throws inside the transaction and rolls it back;
 * - if the transaction fails after a write succeeded, the write is undone so
 *   Valkey matches Postgres again (best effort: `npm run directory:sync`
 *   repairs anything an undo couldn't);
 * - workers are told about the IMEIs only after that, never mid-transaction.
 */
export async function withDirectoryChanges<T>(
  directory: DeviceDirectory,
  transaction: (stage: StageDirectoryWrite) => Promise<T>,
): Promise<T> {
  const changed = new Set<string>();
  const undos: (() => Promise<void>)[] = [];
  const stage: StageDirectoryWrite = async (imeis, write, undo) => {
    await write();
    for (const imei of imeis) changed.add(imei);
    undos.push(undo);
  };
  try {
    return await transaction(stage);
  } catch (error) {
    for (const undo of undos.reverse()) {
      await undo().catch((err: unknown) =>
        getLogger().error(
          { err },
          "device directory: undo after rollback failed, run directory:sync",
        ),
      );
    }
    throw error;
  } finally {
    if (changed.size > 0) {
      await directory
        .announce([...changed])
        .catch((err: unknown) =>
          getLogger().warn(
            { err },
            "device directory: announce failed, workers refresh within a minute",
          ),
        );
    }
  }
}

/** Logs at debug instead of writing to Valkey (IMEIs are device identifiers, not for info logs). */
export class LogDeviceDirectory implements DeviceDirectory {
  async announce(imeis: string[]): Promise<void> {
    getLogger().debug({ imeis }, "device directory: announce");
  }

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
