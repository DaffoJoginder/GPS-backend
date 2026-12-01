import type { Knex } from "knex";
import { Tables } from "../../../core/db/index.js";

/** A guardian account to notify about a trip their child rides. */
export interface TripGuardian {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  language: string;
}

/**
 * Guardians of the riders of one trip: passengers (not LEFT) whose pick-up
 * or drop leg is on the trip's route on the trip's date, guardians who
 * receive alerts, active accounts — all inside the trip's organisation. A
 * guardian of a child on another route or another day is not included.
 */
export class TripGuardians {
  constructor(private readonly db: Knex) {}

  async ofTrip(orgId: string, tripId: string): Promise<TripGuardian[]> {
    const result = (await this.db.raw(
      `SELECT DISTINCT u.id, u.name, u.phone, u.email, u.preferred_language AS language
         FROM ${Tables.TRIPS} t
         JOIN ${Tables.PASSENGER_TRANSPORT} pt ON pt.organization_id = t.organization_id
              AND t.route_id IN (pt.pickup_route_id, pt.drop_route_id)
              AND pt.valid_from <= t.trip_date AND (pt.valid_to IS NULL OR pt.valid_to >= t.trip_date)
         JOIN ${Tables.PASSENGERS} p ON p.id = pt.passenger_id AND p.organization_id = t.organization_id AND p.status <> 'LEFT'
         JOIN ${Tables.PASSENGER_GUARDIANS} g ON g.passenger_id = p.id AND g.organization_id = t.organization_id AND g.receives_alerts
         JOIN ${Tables.USERS} u ON u.id = g.user_id AND u.organization_id = t.organization_id AND u.status = 'ACTIVE'
        WHERE t.organization_id = :orgId AND t.id = :tripId
        ORDER BY u.id`,
      { orgId, tripId },
    )) as { rows: TripGuardian[] };
    return result.rows;
  }
}
