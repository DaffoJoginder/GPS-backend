import { isAvailableForTrips, type CrewRow } from "../fleet/index.js";
import { MessageKey } from "../../i18n/message-keys.js";
import {
  addDays,
  daysBetween,
  isKnownZone,
  wallTimeToInstant,
  weekday,
} from "./clock.js";
import {
  runsOn,
  type GenerateResult,
  type RouteStopRow,
} from "./transport.model.js";
import type { TransportRepos } from "./transport.repos.js";

/** The crew member of `kind` on the vehicle on `isoDate`: PRIMARY first, then BACKUP. */
function crewMember(
  crew: CrewRow[],
  kind: "DRIVER" | "ATTENDANT",
  isoDate: string,
  activeStaff: Set<string>,
): string | null {
  const onDuty = crew.filter(
    (c) =>
      c.kind === kind &&
      activeStaff.has(c.staff_id) &&
      c.valid_from <= isoDate &&
      (c.valid_to === null || c.valid_to >= isoDate),
  );
  const pick =
    onDuty.find((c) => c.role === "PRIMARY") ??
    onDuty.find((c) => c.role === "BACKUP");
  return pick?.staff_id ?? null;
}

/**
 * Creates the trips of an organisation's active routes for every date in
 * [from, to] (inclusive) at the given sites (null: all): a route runs on its
 * weekdays, never on a site holiday that suspends transport, and needs at
 * least two stops. Times are the route's wall-clock times in the site's time
 * zone. The default vehicle and its crew on that date are copied onto the
 * trip; a default vehicle that isn't ACTIVE leaves the trip without one and
 * a `transport.vehicleUnavailable` note (the old job skipped the trip, so it
 * couldn't be reassigned). Idempotent: UNIQUE (route_id, trip_date) with ON
 * CONFLICT DO NOTHING, so reruns and concurrent runs only count `existing`.
 * Call inside a transaction (trip + its stop events are written together).
 */
export async function generateTrips(
  repos: TransportRepos,
  orgId: string,
  siteIds: string[] | null,
  from: string,
  to: string,
): Promise<GenerateResult> {
  const result: GenerateResult = {
    from,
    to,
    created: 0,
    existing: 0,
    skippedHolidays: 0,
  };
  const routes = await repos.routes.activeAtSites(orgId, siteIds);
  if (routes.length === 0) return result;

  const routeSites = [...new Set(routes.map((r) => r.site_id))];
  const vehicleIds = [
    ...new Set(routes.flatMap((r) => r.default_vehicle_id ?? [])),
  ];
  const [sites, holidays, stopRows, vehicles, crew] = await Promise.all([
    repos.sites.findByIds(orgId, routeSites),
    repos.holidays.suspendingBetween(orgId, routeSites, from, to),
    repos.routeStops.forRoutes(
      orgId,
      routes.map((r) => r.id),
    ),
    repos.vehicles.findByIds(orgId, vehicleIds),
    repos.crew.crewFor(orgId, vehicleIds),
  ]);
  const staff = await repos.staff.findByIds(orgId, [
    ...new Set(crew.map((c) => c.staff_id)),
  ]);
  const activeStaff = new Set(
    staff.filter((s) => s.status === "ACTIVE").map((s) => s.id),
  );
  const zoneOf = new Map(
    sites.map((s) => [s.id, isKnownZone(s.timezone) ? s.timezone : "UTC"]),
  );
  const holiday = new Set(holidays.map((h) => `${h.site_id}|${h.date}`));
  const stopsOf = new Map<string, RouteStopRow[]>();
  for (const row of stopRows) {
    stopsOf.set(row.route_id, [...(stopsOf.get(row.route_id) ?? []), row]);
  }
  const vehicleOf = new Map(vehicles.map((v) => [v.id, v]));

  const days = daysBetween(from, to);
  for (let offset = 0; offset <= days; offset += 1) {
    const date = addDays(from, offset);
    const day = weekday(date);
    for (const route of routes) {
      const stops = stopsOf.get(route.id) ?? [];
      // A deleted site's routes have no zone: they don't run.
      const zone = zoneOf.get(route.site_id);
      if (!zone || stops.length < 2 || !runsOn(route, day)) continue;
      if (holiday.has(`${route.site_id}|${date}`)) {
        result.skippedHolidays += 1;
        continue;
      }
      const vehicle = route.default_vehicle_id
        ? vehicleOf.get(route.default_vehicle_id)
        : undefined;
      const usable = vehicle && isAvailableForTrips(vehicle.status);
      const vehicleCrew = usable
        ? crew.filter((c) => c.vehicle_id === vehicle.id)
        : [];
      const trip = await repos.trips.insertIfAbsent(orgId, {
        site_id: route.site_id,
        route_id: route.id,
        trip_date: date,
        status: "SCHEDULED",
        vehicle_id: usable ? vehicle.id : null,
        driver_staff_id: crewMember(vehicleCrew, "DRIVER", date, activeStaff),
        attendant_staff_id: crewMember(
          vehicleCrew,
          "ATTENDANT",
          date,
          activeStaff,
        ),
        planned_start: wallTimeToInstant(date, stops[0].scheduled_time, zone),
        planned_end: wallTimeToInstant(
          date,
          stops[stops.length - 1].scheduled_time,
          zone,
        ),
        started_at: null,
        ended_at: null,
        note:
          route.default_vehicle_id && !usable
            ? MessageKey.TRANSPORT_VEHICLE_UNAVAILABLE
            : null,
        cancel_reason: null,
      });
      if (!trip) {
        result.existing += 1;
        continue;
      }
      await repos.stopEvents.insertMany(
        orgId,
        stops.map((s) => ({
          trip_id: trip.id,
          stop_id: s.stop_id,
          sequence: s.sequence,
          scheduled_at: wallTimeToInstant(date, s.scheduled_time, zone),
        })),
      );
      result.created += 1;
    }
  }
  return result;
}
