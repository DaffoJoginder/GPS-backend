import type { Knex } from "knex";
import { Tables } from "../../../core/db/index.js";
import { TenantRepository } from "../../../core/repository/index.js";
import type { AttendanceEvent, TripAttendance } from "../passenger.model.js";

export class AttendanceRepository extends TenantRepository<TripAttendance> {
  constructor(db: Knex) {
    super(db, Tables.TRIP_ATTENDANCE);
  }

  /** Marks on a trip (optionally only these passengers). */
  async eventsFor(
    orgId: string,
    tripId: string,
    passengerIds?: string[],
  ): Promise<{ passenger_id: string; event: AttendanceEvent }[]> {
    const q = this.scoped(orgId)
      .where({ trip_id: tripId })
      .select("passenger_id", "event");
    if (passengerIds) q.whereIn("passenger_id", passengerIds);
    return (await q) as { passenger_id: string; event: AttendanceEvent }[];
  }

  /**
   * Inserts marks, skipping any (trip, passenger, event) already recorded;
   * returns the ones actually inserted.
   */
  async insertNew(
    orgId: string,
    rows: Omit<TripAttendance, "id" | "organization_id" | "created_at">[],
  ): Promise<{ passenger_id: string; event: AttendanceEvent }[]> {
    if (rows.length === 0) return [];
    return (await this.db(this.table)
      .insert(rows.map((row) => ({ ...row, organization_id: orgId })))
      .onConflict(["trip_id", "passenger_id", "event"])
      .ignore()
      .returning(["passenger_id", "event"])) as {
      passenger_id: string;
      event: AttendanceEvent;
    }[];
  }
}
