import { Router } from "express";
import type { Knex } from "knex";
import { getConfig } from "../../../config.js";
import type { AuthGuards } from "../../../core/authorization/index.js";
import { createMailProvider } from "../../../core/mail/index.js";
import { createTransactionRunner } from "../../../core/repository/index.js";
import { createSmsProvider } from "../../../core/sms/index.js";
import { AuthNotifier } from "../../auth/index.js";
import { createDashboardRouter, DashboardService } from "../dashboard/index.js";
import {
  createDeviceRouter,
  DevicesService,
  LogDeviceDirectory,
  type DeviceDirectory,
} from "../device/index.js";
import { createGatewayRouter, GatewayService } from "../gateway/index.js";
import {
  createInvoiceRouter,
  createOrgInvoiceRouter,
  InvoicesService,
} from "../invoice/index.js";
import {
  createOrganizationRouter,
  OrganizationsService,
} from "../organization/index.js";
import { createPlanRouter, PlansService } from "../plan/index.js";
import {
  createPlatformUserRouter,
  PlatformUsersService,
} from "../platform-user/index.js";
import { createPlatformRepos } from "../platform.repos.js";
import {
  createSubscriptionRouter,
  SubscriptionsService,
} from "../subscription/index.js";

export interface PlatformRouterOptions {
  /** The gateway allow-list; server.ts passes the Valkey one; defaults to the logging stand-in. */
  deviceDirectory?: DeviceDirectory;
}

/**
 * Everything under /api/platform. Every route needs a platform-audience
 * token with the route's platform.* permission, so a tenant token is refused
 * with 403 auth.wrongAudience by the guard itself.
 */
export function createPlatformRouter(
  db: Knex,
  guards: AuthGuards,
  options: PlatformRouterOptions = {},
): Router {
  const config = getConfig();
  const repos = createPlatformRepos(db);
  const transaction = createTransactionRunner(db, createPlatformRepos);
  const notifier = new AuthNotifier(
    createSmsProvider(config),
    createMailProvider(config),
  );

  const router = Router();
  router.use(
    "/dashboard",
    createDashboardRouter(guards, new DashboardService(repos)),
  );
  router.use(
    "/organizations/:id/subscriptions",
    createSubscriptionRouter(
      guards,
      new SubscriptionsService(repos, transaction),
    ),
  );
  const invoices = new InvoicesService(repos, transaction);
  router.use(
    "/organizations/:id/invoices",
    createOrgInvoiceRouter(guards, invoices),
  );
  router.use("/invoices", createInvoiceRouter(guards, invoices));
  router.use(
    "/organizations",
    createOrganizationRouter(
      guards,
      new OrganizationsService(repos, transaction, notifier),
    ),
  );
  router.use("/plans", createPlanRouter(guards, new PlansService(repos)));
  router.use(
    "/devices",
    createDeviceRouter(
      guards,
      new DevicesService(
        repos,
        transaction,
        options.deviceDirectory ?? new LogDeviceDirectory(),
      ),
    ),
  );
  router.use(
    "/users",
    createPlatformUserRouter(
      guards,
      new PlatformUsersService(repos, transaction, notifier),
    ),
  );
  router.use(
    "/gateway",
    createGatewayRouter(
      guards,
      new GatewayService(config.gatewayAdminUrl, config.gatewayAdminToken),
    ),
  );
  return router;
}
