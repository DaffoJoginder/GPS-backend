import type { Knex } from "knex";
import { Tables } from "../../../core/db/index.js";
import { TenantRepository } from "../../../core/repository/index.js";
import type { PassengerTransport, TransportRow } from "../passenger.model.js";

/** passenger_transport: which route and stop a passenger uses, over time. */
export class TransportAssignmentsRepository extends TenantRepository<PassengerTransport> {
  constructor(db: Knex) {
    super(db, Tables.PASSENGER_TRANSPORT);
  }

  private withNames(q: Knex.QueryBuilder): Knex.QueryBuilder {
    const t = this.table;
    return q
      .leftJoin(`${Tables.ROUTES} as pr`, "pr.id", `${t}.pickup_route_id`)
      .leftJoin(`${Tables.STOPS} as ps`, "ps.id", `${t}.pickup_stop_id`)
      .leftJoin(`${Tables.ROUTES} as dr`, "dr.id", `${t}.drop_route_id`)
      .leftJoin(`${Tables.STOPS} as ds`, "ds.id", `${t}.drop_stop_id`)
      .select(
        `${t}.*`,
        "pr.code as pickup_route_code",
        "pr.name as pickup_route_name",
        "ps.name as pickup_stop_name",
        "dr.code as drop_route_code",
        "dr.name as drop_route_name",
        "ds.name as drop_stop_name",
      );
  }

  /**
   * The assignment in force on `today` for each passenger, or else the next
   * future one (so a just-scheduled change shows).
   */
  async currentFor(
    orgId: string,
    passengerIds: string[],
    today: string,
  ): Promise<Map<string, TransportRow>> {
    const map = new Map<string, TransportRow>();
    if (passengerIds.length === 0) return map;
    const t = this.table;
    const rows = (await this.withNames(
      this.scoped(orgId)
        .whereIn(`${t}.passenger_id`, passengerIds)
        .where((q) =>
          q.whereNull(`${t}.valid_to`).orWhere(`${t}.valid_to`, ">=", today),
        )
        .orderBy(`${t}.valid_from`, "asc"),
    )) as TransportRow[];
    for (const row of rows) {
      if (!map.has(row.passenger_id)) map.set(row.passenger_id, row);
    }
    return map;
  }

  async history(orgId: string, passengerId: string): Promise<TransportRow[]> {
    const t = this.table;
    return (await this.withNames(
      this.scoped(orgId)
        .where(`${t}.passenger_id`, passengerId)
        .orderBy(`${t}.valid_from`, "desc"),
    )) as TransportRow[];
  }

  async hasCurrentOrFuture(
    orgId: string,
    passengerId: string,
    today: string,
  ): Promise<boolean> {
    return Boolean(
      await this.scoped(orgId)
        .where({ passenger_id: passengerId })
        .where((q) => q.whereNull("valid_to").orWhere("valid_to", ">=", today))
        .first("id"),
    );
  }

  /**
   * Ends whatever is in force from `from` on: rows starting on/after `from`
   * are dropped (superseded before they began), rows running past it end the
   * day before. Returns how many rows were touched.
   */
  async endFrom(
    orgId: string,
    passengerId: string,
    from: string,
  ): Promise<number> {
    const dropped = (await this.scoped(orgId)
      .where({ passenger_id: passengerId })
      .where("valid_from", ">=", from)
      .del()) as number;
    const closed = (await this.scoped(orgId)
      .where({ passenger_id: passengerId })
      .where("valid_from", "<", from)
      .where((q) => q.whereNull("valid_to").orWhere("valid_to", ">=", from))
      .update({
        valid_to: this.db.raw("?::date - 1", [from]),
      })) as number;
    return dropped + closed;
  }

  /** Passengers (ACTIVE) riding `routeId` on `date`, with the stop of the matching leg. */
  async ridersOn(
    orgId: string,
    routeId: string,
    date: string,
  ): Promise<{ passenger_id: string; stop_id: string }[]> {
    const p = Tables.PASSENGERS;
    const legs = (kind: "pickup" | "drop") =>
      this.scoped(orgId)
        .join(p, `${p}.id`, `${this.table}.passenger_id`)
        .where(`${p}.status`, "ACTIVE")
        .where(`${this.table}.${kind}_route_id`, routeId)
        .where(`${this.table}.valid_from`, "<=", date)
        .where((q) =>
          q
            .whereNull(`${this.table}.valid_to`)
            .orWhere(`${this.table}.valid_to`, ">=", date),
        )
        .select(
          `${this.table}.passenger_id`,
          `${this.table}.${kind}_stop_id as stop_id`,
        );
    const rows = (await legs("pickup").union(legs("drop"))) as {
      passenger_id: string;
      stop_id: string;
    }[];
    // A passenger on both legs of the same route counts once (first stop wins).
    const seen = new Set<string>();
    return rows.filter((r) =>
      seen.has(r.passenger_id) ? false : (seen.add(r.passenger_id), true),
    );
  }
}
