import { Router } from "express";
import type { AuthGuards } from "../../../../core/authorization/index.js";
import { createGatewayController } from "../controller/index.js";
import type { GatewayService } from "../gateway.service.js";

/**
 * /api/platform/gateway/{health,metrics,sessions,events} — the gateway admin
 * API, proxied for platform staff with platform.device.manage (sessions and
 * events carry IMEIs and live positions).
 */
export function createGatewayRouter(
  guards: AuthGuards,
  gateway: GatewayService,
): Router {
  const controller = createGatewayController(gateway);
  const ops = guards.requirePermission("platform.device.manage");
  const router = Router();
  router.get("/health", ops, controller.health);
  router.get("/metrics", ops, controller.metrics);
  router.get("/sessions", ops, controller.sessions);
  router.get("/events", ops, controller.events);
  return router;
}
