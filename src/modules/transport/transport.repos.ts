import type { Knex } from "knex";
import {
  bindEventPublisher,
  type BoundEventPublisher,
} from "../../core/events/index.js";
import { OrganizationsRepository } from "../auth/index.js";
import {
  StaffRepository,
  VehicleStaffRepository,
  VehiclesRepository,
} from "../fleet/index.js";
import { HolidaysRepository, SitesRepository } from "../site/index.js";
import {
  RouteStopsRepository,
  RoutesRepository,
  ScheduleRepository,
  StopsRepository,
  TripStopEventsRepository,
  TripsRepository,
} from "./repository/index.js";

/** Every repository the transport module uses, bound to one Knex (the app DB or a transaction). */
export interface TransportRepos {
  stops: StopsRepository;
  routes: RoutesRepository;
  routeStops: RouteStopsRepository;
  trips: TripsRepository;
  stopEvents: TripStopEventsRepository;
  schedule: ScheduleRepository;
  sites: SitesRepository;
  holidays: HolidaysRepository;
  vehicles: VehiclesRepository;
  staff: StaffRepository;
  crew: VehicleStaffRepository;
  orgs: OrganizationsRepository;
  /** Domain events (trip.started …), written with the same Knex as the change. */
  events: BoundEventPublisher;
}

export function createTransportRepos(db: Knex): TransportRepos {
  return {
    stops: new StopsRepository(db),
    routes: new RoutesRepository(db),
    routeStops: new RouteStopsRepository(db),
    trips: new TripsRepository(db),
    stopEvents: new TripStopEventsRepository(db),
    schedule: new ScheduleRepository(db),
    sites: new SitesRepository(db),
    holidays: new HolidaysRepository(db),
    vehicles: new VehiclesRepository(db),
    staff: new StaffRepository(db),
    crew: new VehicleStaffRepository(db),
    orgs: new OrganizationsRepository(db),
    events: bindEventPublisher(db),
  };
}
