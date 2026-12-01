import { Router } from "express";
import type { Knex } from "knex";
import type {
  AuthGuards,
  EntitlementsProvider,
} from "../../../core/authorization/index.js";
import { createTransactionRunner } from "../../../core/repository/index.js";
import { validateBody } from "../../../core/validation/index.js";
import { MessageKey } from "../../../i18n/message-keys.js";
import { createTripAccess } from "../../transport/index.js";
import { AttendanceService } from "../attendance.service.js";
import { createPassengerController } from "../controller/index.js";
import { ImportService } from "../import.service.js";
import { createPassengerRepos } from "../passenger.repos.js";
import { PassengersService } from "../passenger.service.js";
import {
  addGuardianSchema,
  assignTransportSchema,
  createPassengerSchema,
  markAttendanceBatchSchema,
  markAttendanceSchema,
  updateGuardianSchema,
  updatePassengerSchema,
} from "../passenger.validation.js";

/**
 * /api/passengers (riders, guardians, transport, CSV import),
 * /api/guardian/passengers (a parent's own children) and the roster and
 * attendance under /api/trips/:id — tenant audience.
 */
export function createPassengerRouter(
  db: Knex,
  guards: AuthGuards,
  deps: { entitlements: EntitlementsProvider },
): Router {
  const repos = createPassengerRepos(db);
  const transaction = createTransactionRunner(db, createPassengerRepos);
  const passengers = new PassengersService(
    repos,
    transaction,
    deps.entitlements,
  );
  const controller = createPassengerController({
    passengers,
    imports: new ImportService(repos, transaction, passengers),
    attendance: new AttendanceService(repos, transaction, createTripAccess(db)),
  });
  const { requireAuth, requirePermission, requireAnyPermission } = guards;
  const body = (schema: Parameters<typeof validateBody>[0]) =>
    validateBody(schema, MessageKey.PASSENGER_INVALID_REQUEST);
  const view = requirePermission("passenger.view");
  const manage = requirePermission("passenger.manage");
  const importer = requirePermission("passenger.import");

  const router = Router();
  router.get("/passengers", view, controller.list);
  router.post(
    "/passengers",
    manage,
    body(createPassengerSchema),
    controller.create,
  );
  // Before /passengers/:id so "import-jobs" isn't read as an id.
  router.post("/passengers/import", importer, controller.importCsv);
  router.get("/passengers/import-jobs", importer, controller.listImportJobs);
  router.get("/passengers/import-jobs/:id", importer, controller.getImportJob);
  router.get("/passengers/:id", view, controller.get);
  router.patch(
    "/passengers/:id",
    manage,
    body(updatePassengerSchema),
    controller.update,
  );
  router.delete("/passengers/:id", manage, controller.remove);
  router.get("/passengers/:id/guardians", view, controller.listGuardians);
  router.post(
    "/passengers/:id/guardians",
    manage,
    body(addGuardianSchema),
    controller.addGuardian,
  );
  router.patch(
    "/passengers/:id/guardians/:userId",
    manage,
    body(updateGuardianSchema),
    controller.updateGuardian,
  );
  router.delete(
    "/passengers/:id/guardians/:userId",
    manage,
    controller.removeGuardian,
  );
  router.get("/passengers/:id/transport", view, controller.getTransport);
  router.put(
    "/passengers/:id/transport",
    manage,
    body(assignTransportSchema),
    controller.assignTransport,
  );
  router.delete("/passengers/:id/transport", manage, controller.endTransport);

  router.get(
    "/guardian/passengers",
    requireAuth("tenant"),
    controller.myChildren,
  );

  router.get(
    "/trips/:id/roster",
    requireAnyPermission("trip.view", "trip.view.own"),
    controller.roster,
  );
  router.post(
    "/trips/:id/attendance",
    requirePermission("attendance.mark"),
    body(markAttendanceSchema),
    controller.mark,
  );
  router.post(
    "/trips/:id/attendance/batch",
    requirePermission("attendance.mark"),
    body(markAttendanceBatchSchema),
    controller.markBatch,
  );
  return router;
}
