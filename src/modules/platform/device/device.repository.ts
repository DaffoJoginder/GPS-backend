import type { Knex } from "knex";
import { Tables } from "../../../core/db/index.js";
import {
  BaseRepository,
  type PaginateResult,
} from "../../../core/repository/index.js";
import type { Device, DeviceStatus, NewDevice } from "./device.model.js";

/**
 * Platform device inventory. Allocation and return to stock are single
 * conditional UPDATEs (`WHERE status = ...`), so two concurrent requests
 * can never allocate the same device twice.
 */
export class DevicesRepository extends BaseRepository<Device> {
  constructor(db: Knex) {
    super(db, Tables.DEVICES);
  }

  async findByImeis(imeis: string[]): Promise<Device[]> {
    if (imeis.length === 0) return [];
    return (await this.query().whereIn("imei", imeis)) as Device[];
  }

  /** Inserts the rows whose IMEI is free; rows with a taken IMEI are skipped (not returned). */
  async insertNew(rows: NewDevice[]): Promise<Device[]> {
    if (rows.length === 0) return [];
    return (await this.query()
      .insert(rows.map((row) => ({ ...row, status: "IN_STOCK" })))
      .onConflict("imei")
      .ignore()
      .returning("*")) as Device[];
  }

  async paginateDevices(query: {
    page: number;
    pageSize: number;
    search?: string;
    statuses?: string[];
    protocols?: string[];
    organizationIds?: string[];
  }): Promise<PaginateResult<Device>> {
    return this.paginate({
      page: query.page,
      pageSize: query.pageSize,
      search: query.search,
      searchColumns: ["imei", "sim_number", "model"],
      filters: {
        status: query.statuses,
        protocol: query.protocols,
        organization_id: query.organizationIds,
      },
      orderBy: [
        { column: "created_at", direction: "desc" },
        { column: "imei", direction: "asc" },
      ],
    });
  }

  /** Allocates the in-stock devices among `ids` to `orgId`; returns the ones that moved. */
  async allocate(ids: string[], orgId: string): Promise<Device[]> {
    return (await this.query()
      .whereIn("id", ids)
      .where({ status: "IN_STOCK" })
      .whereNull("organization_id")
      .update({
        status: "ALLOCATED",
        organization_id: orgId,
        allocated_at: this.db.fn.now(),
        updated_at: this.db.fn.now(),
      })
      .returning("*")) as Device[];
  }

  /** Returns an allocated (not installed) device to stock; undefined when it wasn't allocated. */
  async returnToStock(id: string): Promise<Device | undefined> {
    const [row] = (await this.query()
      .where({ id, status: "ALLOCATED" })
      .update({
        status: "IN_STOCK",
        organization_id: null,
        allocated_at: null,
        updated_at: this.db.fn.now(),
      })
      .returning("*")) as Device[];
    return row;
  }

  async countByStatus(): Promise<Record<DeviceStatus, number>> {
    const counts: Record<DeviceStatus, number> = {
      IN_STOCK: 0,
      ALLOCATED: 0,
      INSTALLED: 0,
      FAULTY: 0,
      RETIRED: 0,
    };
    const rows = (await this.query()
      .groupBy("status")
      .select("status")
      .count({ count: "*" })) as { status: DeviceStatus; count: string }[];
    for (const row of rows) counts[row.status] = Number(row.count);
    return counts;
  }

  /**
   * What the gateway's device directory should hold: every device that
   * belongs to an organisation (ALLOCATED/INSTALLED), with the vehicle of its
   * open install, if any. Read by the directory reconciliation.
   */
  async directorySnapshot(): Promise<
    { imei: string; vehicle_id: string | null }[]
  > {
    const d = this.table;
    const vd = Tables.VEHICLE_DEVICES;
    return (await this.db(d)
      .leftJoin(vd, (join) =>
        join.on(`${vd}.device_id`, `${d}.id`).andOnNull(`${vd}.removed_at`),
      )
      .whereIn(`${d}.status`, ["ALLOCATED", "INSTALLED"])
      .whereNotNull(`${d}.organization_id`)
      .select(`${d}.imei`, `${vd}.vehicle_id`)) as {
      imei: string;
      vehicle_id: string | null;
    }[];
  }
}
