// Public API of the fleet module: other modules import only from here.
export { createFleetRouter } from "./route/index.js";
export { createFleetRepos } from "./fleet.repos.js";
export {
  VehiclesRepository,
  StaffRepository,
  VehicleStaffRepository,
} from "./repository/index.js";
export type { FleetRepos } from "./fleet.repos.js";
export { isAvailableForTrips, normalizeRegistration } from "./fleet.model.js";
export type {
  Vehicle,
  VehicleStatus,
  StaffProfile,
  StaffKind,
  CrewRow,
} from "./fleet.model.js";
