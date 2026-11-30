import { Router } from "express";
import type { Knex } from "knex";
import type {
  AuthGuards,
  EntitlementsProvider,
} from "../../../core/authorization/index.js";
import { RateLimiter } from "../../../core/rate-limit/index.js";
import { createTransactionRunner } from "../../../core/repository/index.js";
import { validateBody } from "../../../core/validation/index.js";
import { MessageKey } from "../../../i18n/message-keys.js";
import { createSiteController } from "../controller/index.js";
import type { Geocoder } from "../geocoding/index.js";
import { OrganizationProfileService } from "../organization.service.js";
import { createSiteRepos } from "../site.repos.js";
import { SitesService } from "../site.service.js";
import {
  createHolidaySchema,
  createSiteSchema,
  updateOrganizationSchema,
  updateSiteSchema,
} from "../site.validation.js";

/**
 * /api/sites and /api/organization — tenant audience. Route guards check the
 * permission; the service checks site scope (which sites, for that permission).
 */
export function createSiteRouter(
  db: Knex,
  guards: AuthGuards,
  deps: { entitlements: EntitlementsProvider; geocoder: Geocoder },
): Router {
  const repos = createSiteRepos(db);
  const controller = createSiteController({
    sites: new SitesService(
      repos,
      createTransactionRunner(db, createSiteRepos),
      deps.entitlements,
      deps.geocoder,
      new RateLimiter(db),
    ),
    organization: new OrganizationProfileService(repos),
  });
  const { requireAuth, requirePermission } = guards;
  const view = requirePermission("site.view");
  const manage = requirePermission("site.manage");
  const orgSettings = requirePermission("org_settings.manage");
  const body = (schema: Parameters<typeof validateBody>[0]) =>
    validateBody(schema, MessageKey.SITE_INVALID_REQUEST);

  const router = Router();
  router.get("/organization", orgSettings, controller.getOrganization);
  router.patch(
    "/organization",
    orgSettings,
    body(updateOrganizationSchema),
    controller.updateOrganization,
  );

  router.get("/sites", view, controller.list);
  router.post("/sites", manage, body(createSiteSchema), controller.create);
  // Any tenant user may ask where they hold one of their own permissions.
  router.get("/sites/options", requireAuth("tenant"), controller.options);
  router.get("/sites/geocode", manage, controller.geocode);
  router.get("/sites/:id", view, controller.detail);
  router.patch("/sites/:id", manage, body(updateSiteSchema), controller.update);
  router.delete("/sites/:id", manage, controller.remove);
  router.get("/sites/:id/holidays", view, controller.holidays);
  router.post(
    "/sites/:id/holidays",
    manage,
    body(createHolidaySchema),
    controller.addHoliday,
  );
  router.delete(
    "/sites/:id/holidays/:holidayId",
    manage,
    controller.removeHoliday,
  );
  return router;
}
