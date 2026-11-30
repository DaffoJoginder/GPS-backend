import { Router } from "express";
import type { Knex } from "knex";
import type { AuthGuards } from "../../../core/authorization/index.js";
import { createPlatformRepos } from "../../platform/index.js";
import { BillingService } from "../billing.service.js";
import { createBillingController } from "../controller/index.js";

/**
 * /api/billing: plan, usage and invoices for org_settings.manage holders
 * (as in the old code); the banner for every signed-in tenant user.
 */
export function createBillingRouter(db: Knex, guards: AuthGuards): Router {
  const controller = createBillingController(
    new BillingService(createPlatformRepos(db)),
  );
  const manage = guards.requirePermission("org_settings.manage");
  const router = Router();
  router.get("/billing", manage, controller.summary);
  router.get(
    "/billing/banner",
    guards.requireAuth("tenant"),
    controller.banner,
  );
  router.get("/billing/invoices", manage, controller.invoices);
  router.get("/billing/invoices/:id", manage, controller.invoice);
  router.post("/billing/checkout", manage, controller.checkout);
  return router;
}
