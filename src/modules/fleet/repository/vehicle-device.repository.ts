import type { Knex } from "knex";
import { Tables } from "../../../core/db/index.js";
import { TenantRepository } from "../../../core/repository/index.js";
import type { VehicleDevice, VehicleDeviceWithImei } from "../fleet.model.js";

/** Install history; an open row (removed_at IS NULL) is the current install. */
export class VehicleDevicesRepository extends TenantRepository<VehicleDevice> {
  constructor(db: Knex) {
    super(db, Tables.VEHICLE_DEVICES);
  }

  private withImei(orgId: string): Knex.QueryBuilder {
    const t = this.table;
    return this.scoped(orgId)
      .join(Tables.DEVICES, `${Tables.DEVICES}.id`, `${t}.device_id`)
      .select(`${t}.*`, `${Tables.DEVICES}.imei`);
  }

  async activeForVehicles(
    orgId: string,
    vehicleIds: string[],
  ): Promise<VehicleDeviceWithImei[]> {
    if (vehicleIds.length === 0) return [];
    return (await this.withImei(orgId)
      .whereIn(`${this.table}.vehicle_id`, vehicleIds)
      .whereNull(`${this.table}.removed_at`)) as VehicleDeviceWithImei[];
  }

  async activeForDevices(
    orgId: string,
    deviceIds: string[],
  ): Promise<VehicleDevice[]> {
    if (deviceIds.length === 0) return [];
    return (await this.scoped(orgId)
      .whereIn("device_id", deviceIds)
      .whereNull("removed_at")) as VehicleDevice[];
  }

  async historyForVehicle(
    orgId: string,
    vehicleId: string,
  ): Promise<VehicleDeviceWithImei[]> {
    return (await this.withImei(orgId)
      .where(`${this.table}.vehicle_id`, vehicleId)
      .orderBy(`${this.table}.installed_at`, "desc")
      .orderBy(`${this.table}.id`, "desc")) as VehicleDeviceWithImei[];
  }

  /** Ends an open install; undefined when it was already closed. */
  async close(
    orgId: string,
    id: string,
    removedBy: string,
  ): Promise<VehicleDevice | undefined> {
    const [row] = (await this.scoped(orgId)
      .where({ id })
      .whereNull("removed_at")
      .update({ removed_at: this.db.fn.now(), removed_by: removedBy })
      .returning("*")) as VehicleDevice[];
    return row;
  }
}
