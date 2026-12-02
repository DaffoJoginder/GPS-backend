import { Router } from "express";
import type { Knex } from "knex";
import type { AuthGuards } from "../../../core/authorization/index.js";
import {
  FileReferences,
  type FileStorage,
} from "../../../core/storage/index.js";
import { createTripRosterReader } from "../../passenger/index.js";
import { createFieldController } from "../controller/index.js";
import { FieldService } from "../field.service.js";
import { FieldRepository } from "../repository/field.repository.js";

/**
 * /api/field — the driver/attendant app, tenant audience, `trip.view.own`.
 * The service only shows trips the caller crews; roster photos only of
 * riders on such a trip (crew hold no passenger.view).
 */
export function createFieldRouter(
  db: Knex,
  guards: AuthGuards,
  deps: { storage: FileStorage },
): Router {
  const controller = createFieldController(
    new FieldService(new FieldRepository(db), createTripRosterReader(db), {
      files: new FileReferences(db),
      storage: deps.storage,
    }),
  );
  const own = guards.requirePermission("trip.view.own");
  const router = Router();
  router.get("/field/trips", own, controller.today);
  router.get("/field/trips/:id", own, controller.trip);
  router.get(
    "/field/trips/:tripId/passengers/:passengerId/photo",
    own,
    controller.rosterPhoto,
  );
  return router;
}
