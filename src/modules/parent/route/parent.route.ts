import { Router } from "express";
import type { Knex } from "knex";
import { getConfig } from "../../../config.js";
import type { AuthGuards } from "../../../core/authorization/index.js";
import { createLiveVehicleReader } from "../../tracking/index.js";
import { createParentController } from "../controller/index.js";
import { ParentService } from "../parent.service.js";
import { ParentRepository } from "../repository/parent.repository.js";

/**
 * /api/parent — the parent portal, tenant audience. `trip.view.own` reads
 * children and trips; the live position also needs `tracking.live.own`.
 * The service finds children only through the caller's guardian links.
 */
export function createParentRouter(db: Knex, guards: AuthGuards): Router {
  const controller = createParentController(
    new ParentService(
      new ParentRepository(db),
      createLiveVehicleReader(db, getConfig().telemetry.liveOfflineSeconds),
    ),
  );
  const { requirePermission } = guards;
  const own = requirePermission("trip.view.own");
  const router = Router();
  router.get("/parent/children", own, controller.children);
  router.get("/parent/children/:id", own, controller.child);
  router.get(
    "/parent/children/:id/live",
    requirePermission("tracking.live.own"),
    controller.live,
  );
  router.get("/parent/children/:id/history", own, controller.history);
  return router;
}
