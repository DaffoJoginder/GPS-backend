import type { Knex } from "knex";
import { Tables } from "../../../core/db/index.js";
import { TenantRepository } from "../../../core/repository/index.js";
import type { TripStopEvent, TripStopEventRow } from "../transport.model.js";

export class TripStopEventsRepository extends TenantRepository<TripStopEvent> {
  constructor(db: Knex) {
    super(db, Tables.TRIP_STOP_EVENTS);
  }

  async insertMany(
    orgId: string,
    rows: Pick<
      TripStopEvent,
      "trip_id" | "stop_id" | "sequence" | "scheduled_at"
    >[],
  ): Promise<void> {
    if (rows.length === 0) return;
    await this.db(this.table).insert(
      rows.map((row) => ({ ...row, organization_id: orgId })),
    );
  }

  async forTrip(orgId: string, tripId: string): Promise<TripStopEventRow[]> {
    const t = this.table;
    const s = Tables.STOPS;
    return (await this.scoped(orgId)
      .join(s, `${s}.id`, `${t}.stop_id`)
      .where(`${t}.trip_id`, tripId)
      .orderBy(`${t}.sequence`, "asc")
      .select(
        `${t}.*`,
        `${s}.name`,
        `${s}.latitude`,
        `${s}.longitude`,
        `${s}.radius_meters`,
      )) as TripStopEventRow[];
  }
}
