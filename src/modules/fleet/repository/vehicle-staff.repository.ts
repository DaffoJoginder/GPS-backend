import type { Knex } from "knex";
import { Tables } from "../../../core/db/index.js";
import { TenantRepository } from "../../../core/repository/index.js";
import type { CrewRow, StaffVehicleRow, VehicleStaff } from "../fleet.model.js";

/** Which staff crew which vehicle. */
export class VehicleStaffRepository extends TenantRepository<VehicleStaff> {
  constructor(db: Knex) {
    super(db, Tables.VEHICLE_STAFF);
  }

  async crewFor(orgId: string, vehicleIds: string[]): Promise<CrewRow[]> {
    if (vehicleIds.length === 0) return [];
    const t = this.table;
    const s = Tables.STAFF_PROFILES;
    return (await this.scoped(orgId)
      .join(s, `${s}.id`, `${t}.staff_id`)
      .whereIn(`${t}.vehicle_id`, vehicleIds)
      .select(
        `${t}.*`,
        `${s}.name`,
        `${s}.kind`,
        `${s}.phone`,
        `${s}.licence_expiry`,
      )
      .orderBy(`${t}.role`, "desc")
      .orderByRaw(`lower(${s}.name) asc`)) as CrewRow[];
  }

  async vehiclesFor(
    orgId: string,
    staffId: string,
  ): Promise<StaffVehicleRow[]> {
    const t = this.table;
    const v = Tables.VEHICLES;
    return (await this.scoped(orgId)
      .join(v, `${v}.id`, `${t}.vehicle_id`)
      .whereNull(`${v}.deleted_at`)
      .where(`${t}.staff_id`, staffId)
      .select(`${t}.*`, `${v}.registration_number`)
      .orderBy(`${v}.registration_number`, "asc")) as StaffVehicleRow[];
  }

  /** Replaces a vehicle's whole crew (call inside a transaction). */
  async replaceForVehicle(
    orgId: string,
    vehicleId: string,
    rows: Pick<VehicleStaff, "staff_id" | "role" | "valid_from" | "valid_to">[],
  ): Promise<void> {
    await this.scoped(orgId).where({ vehicle_id: vehicleId }).del();
    if (rows.length === 0) return;
    await this.db(this.table).insert(
      rows.map((row) => ({
        ...row,
        organization_id: orgId,
        vehicle_id: vehicleId,
      })),
    );
  }
}
