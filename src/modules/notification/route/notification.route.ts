import { Router } from "express";
import type { Knex } from "knex";
import type { AuthGuards } from "../../../core/authorization/index.js";
import { validateBody } from "../../../core/validation/index.js";
import { MessageKey } from "../../../i18n/message-keys.js";
import { createNotificationController } from "../controller/index.js";
import { InboxService } from "../inbox.service.js";
import { createNotificationRepos } from "../notification.repos.js";
import {
  preferencesSchema,
  pushTokenRemoveSchema,
  pushTokenSchema,
  templateSchema,
} from "../notification.validation.js";
import { PreferenceService } from "../preference.service.js";
import { SmsWebhookService } from "../sms-webhook.service.js";
import { TemplateService } from "../template.service.js";

/**
 * /api/notifications — the caller's own inbox, preferences and push tokens
 * (any tenant user; every query is scoped to their organisation and id).
 * /api/notification-templates — org-wide notification_settings.manage.
 * /api/webhooks/sms — the SMS provider's signed delivery receipts (no user;
 * app.ts leaves its body raw for the HMAC).
 */
export function createNotificationRouter(
  db: Knex,
  guards: AuthGuards,
  deps: {
    smsWebhookSecret: string | null;
    /** Web Push public key, or null when web push is not configured. */
    vapidPublicKey: string | null;
  },
): Router {
  const repos = createNotificationRepos(db);
  const controller = createNotificationController({
    inbox: new InboxService(repos),
    preferences: new PreferenceService(repos),
    templates: new TemplateService(repos),
    webhook: new SmsWebhookService(repos, deps.smsWebhookSecret),
    pushConfig: {
      webPush: {
        enabled: deps.vapidPublicKey !== null,
        vapidPublicKey: deps.vapidPublicKey,
      },
    },
  });
  const invalid = MessageKey.NOTIFICATION_INVALID_REQUEST;
  const signedIn = guards.requireAuth("tenant");
  const templates = guards.requirePermission("notification_settings.manage");
  const router = Router();
  router.get("/notifications", signedIn, controller.list);
  router.get("/notifications/unread-count", signedIn, controller.unreadCount);
  router.post("/notifications/read-all", signedIn, controller.markAllRead);
  router.get("/notifications/preferences", signedIn, controller.getPreferences);
  router.put(
    "/notifications/preferences",
    signedIn,
    validateBody(preferencesSchema, invalid),
    controller.putPreferences,
  );
  router.get("/notifications/push-config", signedIn, controller.getPushConfig);
  router.post(
    "/notifications/push-tokens",
    signedIn,
    validateBody(pushTokenSchema, invalid),
    controller.registerPushToken,
  );
  router.delete(
    "/notifications/push-tokens",
    signedIn,
    validateBody(pushTokenRemoveSchema, invalid),
    controller.removePushToken,
  );
  router.post("/notifications/:id/read", signedIn, controller.markRead);
  router.get("/notification-templates", templates, controller.listTemplates);
  router.put(
    "/notification-templates/:eventCode/:channel/:language",
    templates,
    validateBody(templateSchema, invalid),
    controller.putTemplate,
  );
  router.delete(
    "/notification-templates/:eventCode/:channel/:language",
    templates,
    controller.revertTemplate,
  );
  router.post("/webhooks/sms", controller.smsWebhook);
  return router;
}
