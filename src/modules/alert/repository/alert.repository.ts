import type { Knex } from "knex";
import { Tables } from "../../../core/db/index.js";
import { TenantRepository } from "../../../core/repository/index.js";
import type { AlertListRow, AlertRow } from "../alert.model.js";
import type { AlertType } from "../alert-types.js";

export type NewAlert = Omit<
  AlertRow,
  | "id"
  | "status"
  | "occurrences"
  | "created_at"
  | "acknowledged_at"
  | "acknowledged_by"
  | "ack_note"
  | "resolved_at"
  | "resolved_by"
  | "resolution_note"
  | "auto_resolved"
>;

export interface AlertFilters {
  /** null = every site of the organisation (and site-less alerts). */
  siteIds: string[] | null;
  status?: string[];
  type?: string[];
  severity?: string[];
  siteId?: string[];
  vehicleId?: string[];
  from?: Date;
  to?: Date;
}

const T = Tables.ALERTS;

export class AlertsRepository extends TenantRepository<AlertRow> {
  constructor(db: Knex) {
    super(db, Tables.ALERTS);
  }

  /** The alert with the names the views show. */
  private viewQuery(orgId: string): Knex.QueryBuilder {
    return this.scoped(orgId)
      .join(`${Tables.VEHICLES} as v`, (j) =>
        j
          .on("v.id", `${T}.vehicle_id`)
          .andOn("v.organization_id", `${T}.organization_id`),
      )
      .leftJoin(`${Tables.SITES} as s`, "s.id", `${T}.site_id`)
      .leftJoin(`${Tables.ROUTES} as r`, "r.id", `${T}.route_id`)
      .leftJoin(`${Tables.USERS} as ua`, "ua.id", `${T}.acknowledged_by`)
      .leftJoin(`${Tables.USERS} as ur`, "ur.id", `${T}.resolved_by`)
      .leftJoin(`${Tables.USERS} as ub`, "ub.id", `${T}.raised_by`)
      .select(
        `${T}.*`,
        "v.registration_number",
        "s.name as site_name",
        "r.code as route_code",
        "ua.name as acknowledged_by_name",
        "ur.name as resolved_by_name",
        "ub.name as raised_by_name",
      );
  }

  async view(orgId: string, id: string): Promise<AlertListRow | undefined> {
    return (await this.viewQuery(orgId).where(`${T}.id`, id).first()) as
      AlertListRow | undefined;
  }

  async views(orgId: string, ids: string[]): Promise<AlertListRow[]> {
    if (ids.length === 0) return [];
    return (await this.viewQuery(orgId).whereIn(
      `${T}.id`,
      ids,
    )) as AlertListRow[];
  }

  async list(
    orgId: string,
    filters: AlertFilters,
    page: number,
    pageSize: number,
  ): Promise<{ data: AlertListRow[]; total: number }> {
    const q = this.scoped(orgId);
    if (filters.siteIds) q.whereIn(`${T}.site_id`, filters.siteIds);
    if (filters.status) q.whereIn(`${T}.status`, filters.status);
    if (filters.type) q.whereIn(`${T}.type`, filters.type);
    if (filters.severity) q.whereIn(`${T}.severity`, filters.severity);
    if (filters.siteId) q.whereIn(`${T}.site_id`, filters.siteId);
    if (filters.vehicleId) q.whereIn(`${T}.vehicle_id`, filters.vehicleId);
    if (filters.from) q.where(`${T}.created_at`, ">=", filters.from);
    if (filters.to) q.where(`${T}.created_at`, "<", filters.to);
    const [{ count }] = (await q.clone().count({ count: "*" })) as {
      count: string;
    }[];
    const ids = (await q
      .orderBy([
        { column: `${T}.created_at`, order: "desc" },
        { column: `${T}.id`, order: "desc" },
      ])
      .limit(pageSize)
      .offset((page - 1) * pageSize)
      .select(`${T}.id`)) as { id: string }[];
    const rows = await this.views(
      orgId,
      ids.map((r) => r.id),
    );
    const order = new Map(ids.map((r, i) => [r.id, i]));
    rows.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
    return { data: rows, total: Number(count) };
  }

  async findByDedupe(
    orgId: string,
    key: string,
  ): Promise<AlertRow | undefined> {
    return this.findOne(orgId, { dedupe_key: key } as Partial<AlertRow>);
  }

  /** The newest alert of a type for a vehicle (cooldown / open-alert check). */
  async latestFor(
    orgId: string,
    vehicleId: string,
    type: AlertType,
  ): Promise<AlertRow | undefined> {
    return (await this.scoped(orgId)
      .where({ vehicle_id: vehicleId, type })
      .orderByRaw("(status <> 'RESOLVED') DESC, created_at DESC")
      .first()) as AlertRow | undefined;
  }

  /** Serialises raises of one (vehicle, type) for the rest of the transaction. */
  async lockVehicleType(vehicleId: string, type: AlertType): Promise<void> {
    await this.db.raw("SELECT pg_advisory_xact_lock(hashtextextended(?, 8))", [
      `alert:${vehicleId}:${type}`,
    ]);
  }

  /** Inserts unless the dedupe key exists (a redelivery); undefined then. */
  async insertOnce(
    orgId: string,
    row: NewAlert,
  ): Promise<AlertRow | undefined> {
    const [created] = (await this.db(T)
      .insert({
        ...row,
        organization_id: orgId,
        data: JSON.stringify(row.data),
      })
      .onConflict(this.db.raw("(organization_id, dedupe_key)"))
      .ignore()
      .returning("*")) as AlertRow[];
    return created;
  }

  async bump(orgId: string, id: string, at: Date): Promise<void> {
    await this.scoped(orgId)
      .where({ id })
      .update({
        occurrences: this.db.raw("occurrences + 1"),
        last_occurred_at: this.db.raw("GREATEST(last_occurred_at, ?)", [at]),
      });
  }

  /** OPEN → ACKNOWLEDGED, conditionally (two people acknowledging can't both win). */
  async acknowledge(
    orgId: string,
    id: string,
    userId: string,
    note: string | null,
  ): Promise<boolean> {
    const n = (await this.scoped(orgId).where({ id, status: "OPEN" }).update({
      status: "ACKNOWLEDGED",
      acknowledged_at: this.db.fn.now(),
      acknowledged_by: userId,
      ack_note: note,
    })) as number;
    return n > 0;
  }

  async resolve(
    orgId: string,
    id: string,
    userId: string,
    note: string | null,
  ): Promise<boolean> {
    const n = (await this.scoped(orgId)
      .where({ id })
      .whereNot({ status: "RESOLVED" })
      .update({
        status: "RESOLVED",
        acknowledged_at: this.db.raw("COALESCE(acknowledged_at, now())"),
        acknowledged_by: this.db.raw("COALESCE(acknowledged_by, ?)", [userId]),
        resolved_at: this.db.fn.now(),
        resolved_by: userId,
        resolution_note: note,
      })) as number;
    return n > 0;
  }

  /** The condition cleared (power back, battery charged): resolves the open alert, if any. */
  async autoResolve(
    orgId: string,
    vehicleId: string,
    type: AlertType,
  ): Promise<AlertRow[]> {
    return (await this.scoped(orgId)
      .where({ vehicle_id: vehicleId, type })
      .whereNot({ status: "RESOLVED" })
      .update({
        status: "RESOLVED",
        resolved_at: this.db.fn.now(),
        auto_resolved: true,
      })
      .returning("*")) as AlertRow[];
  }
}
