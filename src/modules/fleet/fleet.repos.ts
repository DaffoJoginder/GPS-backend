import type { Knex } from "knex";
import { AuditRepository, type AuditLog } from "../../core/audit/index.js";
import { FileReferences } from "../../core/storage/index.js";
import { SitesRepository } from "../site/index.js";
import {
  FleetUsersRepository,
  OrgDevicesRepository,
  StaffRepository,
  VehicleDevicesRepository,
  VehiclesRepository,
  VehicleStaffRepository,
} from "./repository/index.js";

/** Every repository the fleet module uses, bound to one Knex (the app DB or a transaction). */
export interface FleetRepos {
  vehicles: VehiclesRepository;
  installs: VehicleDevicesRepository;
  devices: OrgDevicesRepository;
  staff: StaffRepository;
  crew: VehicleStaffRepository;
  users: FleetUsersRepository;
  sites: SitesRepository;
  audit: AuditLog;
  /** Uploaded files a staff photo may point at. */
  files: FileReferences;
}

export function createFleetRepos(db: Knex): FleetRepos {
  return {
    vehicles: new VehiclesRepository(db),
    installs: new VehicleDevicesRepository(db),
    devices: new OrgDevicesRepository(db),
    staff: new StaffRepository(db),
    crew: new VehicleStaffRepository(db),
    users: new FleetUsersRepository(db),
    audit: new AuditRepository(db),
    sites: new SitesRepository(db),
    files: new FileReferences(db),
  };
}
