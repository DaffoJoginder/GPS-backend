import { Router } from "express";
import type { Knex } from "knex";
import type { AuthGuards } from "../../../core/authorization/index.js";
import { getConfig } from "../../../config.js";
import { createTripAccess } from "../../transport/index.js";
import { createTrackingController } from "../controller/index.js";
import { TrackingRepository } from "../repository/tracking.repository.js";
import { TrackingAccess } from "../tracking-access.js";
import { TrackingService } from "../tracking.service.js";

/**
 * /api/tracking — tenant audience. Guards check the permission; the service
 * checks site scope, own vehicles and trip access.
 */
export function createTrackingRouter(db: Knex, guards: AuthGuards): Router {
  const repo = new TrackingRepository(db);
  const controller = createTrackingController(
    new TrackingService(
      repo,
      new TrackingAccess(repo),
      createTripAccess(db),
      getConfig().telemetry.liveOfflineSeconds,
    ),
  );
  const { requirePermission, requireAnyPermission } = guards;
  const router = Router();
  const live = requireAnyPermission("tracking.live", "tracking.live.own");
  router.get("/tracking/live", live, controller.live);
  router.get("/tracking/vehicles/:id/live", live, controller.vehicleLive);
  router.get(
    "/tracking/vehicles/:id/history",
    requirePermission("tracking.history"),
    controller.history,
  );
  router.get(
    "/tracking/vehicles/:id/distance",
    requirePermission("tracking.history"),
    controller.distance,
  );
  router.get(
    "/tracking/trips/:id/track",
    requireAnyPermission("tracking.history", "trip.view", "trip.view.own"),
    controller.tripTrack,
  );
  return router;
}
