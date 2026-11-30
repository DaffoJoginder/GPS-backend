import { Router } from "express";
import type { Knex } from "knex";
import type {
  AuthGuards,
  EntitlementsProvider,
} from "../../../core/authorization/index.js";
import { createTransactionRunner } from "../../../core/repository/index.js";
import { validateBody } from "../../../core/validation/index.js";
import { MessageKey } from "../../../i18n/message-keys.js";
import type { DeviceDirectory } from "../../platform/index.js";
import { createFleetController } from "../controller/index.js";
import { createFleetRepos } from "../fleet.repos.js";
import {
  createStaffSchema,
  createVehicleSchema,
  installDeviceSchema,
  replaceCrewSchema,
  updateStaffSchema,
  updateVehicleSchema,
} from "../fleet.validation.js";
import { StaffService } from "../staff.service.js";
import { VehiclesService } from "../vehicle.service.js";

/**
 * /api/vehicles, /api/devices and /api/staff — tenant audience. Route guards
 * check the permission; services check site scope for it.
 */
export function createFleetRouter(
  db: Knex,
  guards: AuthGuards,
  deps: {
    entitlements: EntitlementsProvider;
    deviceDirectory: DeviceDirectory;
  },
): Router {
  const repos = createFleetRepos(db);
  const transaction = createTransactionRunner(db, createFleetRepos);
  const controller = createFleetController({
    vehicles: new VehiclesService(
      repos,
      transaction,
      deps.entitlements,
      deps.deviceDirectory,
    ),
    staff: new StaffService(repos, transaction),
  });
  const { requirePermission } = guards;
  const body = (schema: Parameters<typeof validateBody>[0]) =>
    validateBody(schema, MessageKey.FLEET_INVALID_REQUEST);

  const router = Router();
  router.get(
    "/vehicles",
    requirePermission("vehicle.view"),
    controller.listVehicles,
  );
  router.post(
    "/vehicles",
    requirePermission("vehicle.manage"),
    body(createVehicleSchema),
    controller.createVehicle,
  );
  router.get(
    "/vehicles/:id",
    requirePermission("vehicle.view"),
    controller.getVehicle,
  );
  router.patch(
    "/vehicles/:id",
    requirePermission("vehicle.manage"),
    body(updateVehicleSchema),
    controller.updateVehicle,
  );
  router.delete(
    "/vehicles/:id",
    requirePermission("vehicle.manage"),
    controller.deleteVehicle,
  );
  router.post(
    "/vehicles/:id/device",
    requirePermission("device.assign"),
    body(installDeviceSchema),
    controller.installDevice,
  );
  router.delete(
    "/vehicles/:id/device",
    requirePermission("device.assign"),
    controller.uninstallDevice,
  );
  router.get(
    "/vehicles/:id/devices",
    requirePermission("device.view"),
    controller.installHistory,
  );
  router.get(
    "/vehicles/:id/staff",
    requirePermission("vehicle.view"),
    controller.getCrew,
  );
  router.put(
    "/vehicles/:id/staff",
    requirePermission("staff.manage"),
    body(replaceCrewSchema),
    controller.replaceCrew,
  );

  router.get(
    "/devices",
    requirePermission("device.view"),
    controller.listDevices,
  );

  router.get("/staff", requirePermission("staff.view"), controller.listStaff);
  router.post(
    "/staff",
    requirePermission("staff.manage"),
    body(createStaffSchema),
    controller.createStaff,
  );
  router.get(
    "/staff/:id",
    requirePermission("staff.view"),
    controller.getStaff,
  );
  router.patch(
    "/staff/:id",
    requirePermission("staff.manage"),
    body(updateStaffSchema),
    controller.updateStaff,
  );
  return router;
}
