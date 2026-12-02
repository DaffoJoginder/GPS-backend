// Public API of the notification module: other modules and the entry points import only from here.
import type { Knex } from "knex";
import type { Logger } from "pino";
import type { EntitlementsProvider } from "../../core/authorization/index.js";
import type { MailProvider } from "../../core/mail/index.js";
import type { PushProvider } from "../../core/push/index.js";
import type { RoomAuthorizer } from "../../core/realtime/index.js";
import type { SmsProvider } from "../../core/sms/index.js";
import { createPermissionHolders } from "../access/index.js";
import { TripGuardians } from "../passenger/index.js";
import { DeliveryWorker } from "./delivery-worker.js";
import { createNotificationRepos } from "./notification.repos.js";
import { Notifier } from "./notifier.js";

export { createNotificationRouter } from "./route/index.js";
export { Notifier, notificationEvents } from "./notifier.js";
export type { NotifyInput, NotifyResult } from "./notifier.js";
export { DeliveryWorker, backoffSeconds, pushUrl } from "./delivery-worker.js";
export { signWebhook } from "./sms-webhook.service.js";
export {
  alertEventCode,
  resolveChannels,
  EVENTS,
} from "./notification-events.js";
export { renderTemplate, unknownPlaceholders } from "./template-render.js";
export { CHANNELS, SEVERITIES } from "./notification.model.js";
export type {
  Channel,
  NotificationParams,
  NotificationView,
  Severity,
} from "./notification.model.js";

/**
 * Retention job for the worker's maintenance scheduler: inbox rows and
 * finished outbox rows older than `days`, in every organisation.
 */
export function notificationRetentionJob(days: number) {
  return {
    name: "notifications",
    async run(trx: Knex): Promise<number> {
      const repos = createNotificationRepos(trx);
      return (
        (await repos.deliveries.purgeFinishedOlderThan(days)) +
        (await repos.notifications.purgeOlderThan(days))
      );
    },
  };
}

/** Metrics: the delivery outbox backlog across organisations. */
export function notificationOutboxBacklog(db: Knex) {
  return createNotificationRepos(db).deliveries.backlogAcrossOrgs();
}

/** Attempts before an outbox row is FAILED (NOTIFICATION_DELIVERY_MAX_ATTEMPTS). */
export const DEFAULT_MAX_ATTEMPTS = 5;

/**
 * A notifier bound to `db` — the app DB or the caller's transaction, so an
 * alert and the notifications announcing it commit together.
 */
export function createNotifier(
  db: Knex,
  entitlements: EntitlementsProvider,
  maxAttempts = DEFAULT_MAX_ATTEMPTS,
): Notifier {
  return new Notifier(
    createNotificationRepos(db),
    createPermissionHolders(db, entitlements),
    new TripGuardians(db),
    maxAttempts,
  );
}

export function createDeliveryWorker(deps: {
  db: Knex;
  sms: SmsProvider;
  mail: MailProvider;
  push: PushProvider;
  logger: Logger;
  intervalMs: number;
  batchSize: number;
}): DeliveryWorker {
  return new DeliveryWorker(
    createNotificationRepos(deps.db),
    { sms: deps.sms, mail: deps.mail, push: deps.push },
    deps.logger,
    { intervalMs: deps.intervalMs, batchSize: deps.batchSize },
  );
}

/** Realtime: a user may join only their own `user:<id>` room. */
export const personalRoomAuthorizer: RoomAuthorizer = {
  async canJoin(actor, room) {
    return (
      room.kind === "user" &&
      actor.audience === "tenant" &&
      room.id === actor.userId
    );
  },
};
