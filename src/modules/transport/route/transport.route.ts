import { Router } from "express";
import type { Knex } from "knex";
import type { AuthGuards } from "../../../core/authorization/index.js";
import { createTransactionRunner } from "../../../core/repository/index.js";
import { validateBody } from "../../../core/validation/index.js";
import { MessageKey } from "../../../i18n/message-keys.js";
import { createTransportController } from "../controller/index.js";
import { RoutesService } from "../route.service.js";
import { StopsService } from "../stop.service.js";
import { TripsService } from "../trip.service.js";
import { createTransportRepos } from "../transport.repos.js";
import {
  cancelTripSchema,
  createRouteSchema,
  createStopSchema,
  generateTripsSchema,
  reassignTripSchema,
  replaceRouteStopsSchema,
  updateRouteSchema,
  updateStopSchema,
} from "../transport.validation.js";

/**
 * /api/stops, /api/routes and /api/trips — tenant audience. Route guards
 * check the permission; services check site scope (and crew, for trips).
 */
export function createTransportRouter(db: Knex, guards: AuthGuards): Router {
  const repos = createTransportRepos(db);
  const transaction = createTransactionRunner(db, createTransportRepos);
  const controller = createTransportController({
    stops: new StopsService(repos),
    routes: new RoutesService(repos, transaction),
    trips: new TripsService(repos, transaction),
  });
  const { requirePermission, requireAnyPermission } = guards;
  const body = (schema: Parameters<typeof validateBody>[0]) =>
    validateBody(schema, MessageKey.TRANSPORT_INVALID_REQUEST);

  const router = Router();
  router.get("/stops", requirePermission("stop.view"), controller.listStops);
  router.post(
    "/stops",
    requirePermission("stop.manage"),
    body(createStopSchema),
    controller.createStop,
  );
  router.get("/stops/:id", requirePermission("stop.view"), controller.getStop);
  router.patch(
    "/stops/:id",
    requirePermission("stop.manage"),
    body(updateStopSchema),
    controller.updateStop,
  );
  router.delete(
    "/stops/:id",
    requirePermission("stop.manage"),
    controller.deleteStop,
  );

  router.get("/routes", requirePermission("route.view"), controller.listRoutes);
  router.post(
    "/routes",
    requirePermission("route.manage"),
    body(createRouteSchema),
    controller.createRoute,
  );
  router.get(
    "/routes/:id",
    requirePermission("route.view"),
    controller.getRoute,
  );
  router.patch(
    "/routes/:id",
    requirePermission("route.manage"),
    body(updateRouteSchema),
    controller.updateRoute,
  );
  router.delete(
    "/routes/:id",
    requirePermission("route.manage"),
    controller.deleteRoute,
  );
  router.put(
    "/routes/:id/stops",
    requirePermission("route.manage"),
    body(replaceRouteStopsSchema),
    controller.replaceRouteStops,
  );

  const viewTrips = requireAnyPermission("trip.view", "trip.view.own");
  router.get("/trips", viewTrips, controller.listTrips);
  router.post(
    "/trips/generate",
    requirePermission("route.manage"),
    body(generateTripsSchema),
    controller.generateTrips,
  );
  router.get("/trips/:id", viewTrips, controller.getTrip);
  router.post(
    "/trips/:id/start",
    requirePermission("trip.operate"),
    controller.startTrip,
  );
  router.post(
    "/trips/:id/end",
    requirePermission("trip.operate"),
    controller.endTrip,
  );
  router.post(
    "/trips/:id/cancel",
    requirePermission("trip.operate"),
    body(cancelTripSchema),
    controller.cancelTrip,
  );
  router.patch(
    "/trips/:id",
    requirePermission("trip.operate"),
    body(reassignTripSchema),
    controller.reassignTrip,
  );
  return router;
}
