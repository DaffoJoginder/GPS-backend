import { Router } from "express";
import type { Knex } from "knex";
import { getConfig } from "./config.js";
import {
  createAuthGuards,
  type AccessTokenVerifier,
  type ActorResolver,
  type EntitlementsProvider,
} from "./core/authorization/index.js";
import {
  MemoryRealtimeBus,
  type RealtimePublisher,
  type RoomAuthorizer,
} from "./core/realtime/index.js";
import {
  createAccessRouter,
  createActorResolver,
} from "./modules/access/index.js";
import { createFileStorage, type FileStorage } from "./core/storage/index.js";
import { createAlertRouter } from "./modules/alert/index.js";
import { createBillingRouter } from "./modules/billing/index.js";
import { createDashboardRouter } from "./modules/dashboard/index.js";
import { createAuthRouter, TokenService } from "./modules/auth/index.js";
import { createFieldRouter } from "./modules/field/index.js";
import { createFleetRouter } from "./modules/fleet/index.js";
import { healthRouter } from "./modules/health/index.js";
import {
  createNotificationRouter,
  personalRoomAuthorizer,
} from "./modules/notification/index.js";
import { createParentRouter } from "./modules/parent/index.js";
import { createPassengerRouter } from "./modules/passenger/index.js";
import { createReportRouter } from "./modules/report/index.js";
import { createSystemRouter } from "./modules/system/index.js";
import {
  createEntitlementsProvider,
  createPlatformRouter,
  LogDeviceDirectory,
  type DeviceDirectory,
} from "./modules/platform/index.js";
import {
  createGeocoder,
  createSiteRouter,
  type Geocoder,
} from "./modules/site/index.js";
import {
  createTrackingRoomAuthorizer,
  createTrackingRouter,
} from "./modules/tracking/index.js";
import { createTransportRouter } from "./modules/transport/index.js";

/**
 * Token verification and actor resolution, shared by the HTTP guards and the
 * realtime gateway (server.ts), so a socket sees exactly the permissions a
 * request would.
 */
export function createAuthDeps(
  db: Knex,
  entitlements: EntitlementsProvider = createEntitlementsProvider(db),
): { verifier: AccessTokenVerifier; resolver: ActorResolver } {
  return {
    verifier: new TokenService(),
    resolver: createActorResolver(db, entitlements),
  };
}

/** Room checks for the realtime gateway: tracking rooms, and each user's own `user:` room (alerts, inbox). */
export function createRealtimeAuthorizer(db: Knex): RoomAuthorizer {
  const tracking = createTrackingRoomAuthorizer(db);
  return {
    canJoin: (actor, room) =>
      room.kind === "user"
        ? personalRoomAuthorizer.canJoin(actor, room)
        : tracking.canJoin(actor, room),
  };
}

export interface ApiDeps {
  /** Gateway allow-list and imei → vehicle map: Valkey in server.ts, a log-only default, a spy in tests. */
  deviceDirectory?: DeviceDirectory;
  /** Address search for site pins; defaults to GEOCODER_PROVIDER; tests pass a fake. */
  geocoder?: Geocoder;
  /** Live events raised by API requests (alert acknowledged, field SOS): Valkey in server.ts, an in-memory bus by default/tests. */
  realtimePublisher?: RealtimePublisher;
  /** Uploaded files and report exports; defaults to STORAGE_* (local disk); tests pass a temp dir. */
  storage?: FileStorage;
}

/**
 * Everything under /api, composed in one place so app.ts only mounts this once.
 * Each feature module exports its router (or a `create<Name>Router(db)` factory)
 * from its index.ts and is mounted here. The auth guards are built here too:
 * the auth module verifies tokens, the access module resolves the actor, and
 * core/authorization only knows the two interfaces. The platform module
 * supplies the organisation entitlements (plan features and limits, enabled
 * modules) the access, site and fleet modules apply, so none imports the
 * others' insides. One DeviceDirectory serves platform (allocation) and fleet
 * (install).
 */
export function createApiRouter(db: Knex, deps: ApiDeps = {}): Router {
  const entitlements = createEntitlementsProvider(db);
  const deviceDirectory = deps.deviceDirectory ?? new LogDeviceDirectory();
  const geocoder = deps.geocoder ?? createGeocoder(getConfig().geocoder);
  const { verifier, resolver } = createAuthDeps(db, entitlements);
  const guards = createAuthGuards(verifier, resolver);
  const storage = deps.storage ?? createFileStorage(getConfig().storage);
  const router = Router();
  router.use("/health", healthRouter);
  router.use("/auth", createAuthRouter(db, guards));
  // Before /platform: it also serves GET /api/platform/audit-logs.
  router.use(createSystemRouter(db, guards, { storage }));
  router.use(
    "/platform",
    createPlatformRouter(db, guards, { deviceDirectory }),
  );
  router.use(createAccessRouter(db, guards, entitlements));
  router.use(createSiteRouter(db, guards, { entitlements, geocoder }));
  router.use(createFleetRouter(db, guards, { entitlements, deviceDirectory }));
  router.use(createTransportRouter(db, guards));
  router.use(createPassengerRouter(db, guards, { entitlements }));
  router.use(createTrackingRouter(db, guards));
  router.use(createFieldRouter(db, guards, { storage }));
  router.use(createParentRouter(db, guards));
  const config = getConfig();
  router.use(
    createAlertRouter(db, guards, {
      entitlements,
      publisher: deps.realtimePublisher ?? new MemoryRealtimeBus(),
      maxAttempts: config.notifications.deliveryMaxAttempts,
    }),
  );
  router.use(
    createNotificationRouter(db, guards, {
      smsWebhookSecret: config.smsWebhookSecret,
      // PUSH_PROVIDER=log sends nothing, so browsers are not asked to subscribe.
      vapidPublicKey:
        config.pushProvider === "log"
          ? null
          : (config.push?.vapid?.publicKey ?? null),
    }),
  );
  router.use(createDashboardRouter(db, guards));
  router.use(createReportRouter(db, guards, { storage }));
  router.use(createBillingRouter(db, guards));
  return router;
}
