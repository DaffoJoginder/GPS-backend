import type { Knex } from "knex";
import { FileReferences } from "../../core/storage/index.js";
import { createParentAccounts, type ParentAccounts } from "../access/index.js";
import { OrganizationsRepository } from "../auth/index.js";
import { SitesRepository } from "../site/index.js";
import {
  RouteStopsRepository,
  RoutesRepository,
  StopsRepository,
  TripsRepository,
} from "../transport/index.js";
import {
  AttendanceRepository,
  GuardiansRepository,
  ImportJobsRepository,
  PassengersRepository,
  TransportAssignmentsRepository,
} from "./repository/index.js";

/** Every repository the passenger module uses, bound to one Knex (the app DB or a transaction). */
export interface PassengerRepos {
  passengers: PassengersRepository;
  guardians: GuardiansRepository;
  assignments: TransportAssignmentsRepository;
  imports: ImportJobsRepository;
  attendance: AttendanceRepository;
  sites: SitesRepository;
  routes: RoutesRepository;
  routeStops: RouteStopsRepository;
  stops: StopsRepository;
  trips: TripsRepository;
  /** The organisation row, for its time zone ("today" is the org-local day). */
  orgs: OrganizationsRepository;
  /** Guardian accounts, through the access module (same transaction). */
  parents: ParentAccounts;
  /** Uploaded files a rider's photo may point at. */
  files: FileReferences;
}

export function createPassengerRepos(db: Knex): PassengerRepos {
  return {
    passengers: new PassengersRepository(db),
    guardians: new GuardiansRepository(db),
    assignments: new TransportAssignmentsRepository(db),
    imports: new ImportJobsRepository(db),
    attendance: new AttendanceRepository(db),
    sites: new SitesRepository(db),
    routes: new RoutesRepository(db),
    routeStops: new RouteStopsRepository(db),
    stops: new StopsRepository(db),
    trips: new TripsRepository(db),
    orgs: new OrganizationsRepository(db),
    parents: createParentAccounts(db),
    files: new FileReferences(db),
  };
}
