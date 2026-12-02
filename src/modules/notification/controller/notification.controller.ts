import type { Request, Response } from "express";
import {
  getActor,
  getActorOrgId,
  grantFor,
  type Actor,
} from "../../../core/authorization/index.js";
import {
  HttpError,
  parseListQuery,
  readTextBody,
  sendSuccess,
  uuidParam,
} from "../../../core/http/index.js";
import { MessageKey } from "../../../i18n/message-keys.js";
import type { InboxService } from "../inbox.service.js";
import type { OutboundChannel } from "../notification.model.js";
import {
  listQuerySchema,
  type PushTokenInput,
} from "../notification.validation.js";
import type { PreferenceService } from "../preference.service.js";
import type { SmsWebhookService } from "../sms-webhook.service.js";
import type { TemplateKey, TemplateService } from "../template.service.js";

const WEBHOOK_MAX_BYTES = 64 * 1024;

function self(req: Request) {
  const actor = getActor(req);
  return { orgId: getActorOrgId(actor), userId: actor.userId, actor };
}

/** The sites whose notifications reach the caller (null: every site). */
function notifiedSites(actor: Actor): string[] | null {
  return actor.scope === "ORG" ? null : actor.siteIds;
}

/** Templates are an organisation-wide setting: the permission must be held org-wide. */
function orgWideTemplates(req: Request) {
  const { orgId, userId, actor } = self(req);
  if (grantFor(actor, "notification_settings.manage").scope !== "ORG") {
    throw new HttpError(403, MessageKey.ACCESS_SCOPE_OUT_OF_BOUNDS);
  }
  return { orgId, userId };
}

function templateKey(req: Request): TemplateKey {
  return {
    eventCode: String(req.params.eventCode),
    channel: String(req.params.channel) as OutboundChannel,
    language: String(req.params.language),
  };
}

export interface PushConfigView {
  webPush: { enabled: boolean; vapidPublicKey: string | null };
}

export function createNotificationController(services: {
  inbox: InboxService;
  preferences: PreferenceService;
  templates: TemplateService;
  webhook: SmsWebhookService;
  pushConfig: PushConfigView;
}) {
  const { inbox, preferences, templates, webhook, pushConfig } = services;
  return {
    /** What a client needs to register for push (the VAPID public key is public by design). */
    async getPushConfig(_req: Request, res: Response): Promise<void> {
      sendSuccess(res, 200, pushConfig);
    },

    async list(req: Request, res: Response): Promise<void> {
      const { orgId, userId } = self(req);
      const parsed = listQuerySchema.safeParse(req.query);
      if (!parsed.success)
        throw new HttpError(400, MessageKey.NOTIFICATION_INVALID_REQUEST);
      const { page, pageSize } = parseListQuery(req, { filterKeys: [] });
      const result = await inbox.list(orgId, userId, {
        unreadOnly: parsed.data.unread === "true",
        page,
        pageSize,
      });
      sendSuccess(res, 200, result.data, result.meta);
    },

    async unreadCount(req: Request, res: Response): Promise<void> {
      const { orgId, userId } = self(req);
      sendSuccess(res, 200, await inbox.unreadCount(orgId, userId));
    },

    async markRead(req: Request, res: Response): Promise<void> {
      const { orgId, userId } = self(req);
      const id = uuidParam(req, "id", MessageKey.NOTIFICATION_NOT_FOUND);
      sendSuccess(res, 200, await inbox.markRead(orgId, userId, id));
    },

    async markAllRead(req: Request, res: Response): Promise<void> {
      const { orgId, userId } = self(req);
      sendSuccess(res, 200, await inbox.markAllRead(orgId, userId));
    },

    async getPreferences(req: Request, res: Response): Promise<void> {
      const { orgId, userId, actor } = self(req);
      sendSuccess(
        res,
        200,
        await preferences.get(orgId, userId, notifiedSites(actor)),
      );
    },

    async putPreferences(req: Request, res: Response): Promise<void> {
      const { orgId, userId, actor } = self(req);
      sendSuccess(
        res,
        200,
        await preferences.update(orgId, userId, notifiedSites(actor), req.body),
      );
    },

    async registerPushToken(req: Request, res: Response): Promise<void> {
      const { orgId, userId } = self(req);
      const body = req.body as PushTokenInput;
      await inbox.registerPushToken(
        orgId,
        userId,
        body.token,
        body.platform,
        body.platform === "web" ? body.keys : null,
      );
      res.status(204).send();
    },

    async removePushToken(req: Request, res: Response): Promise<void> {
      const { orgId, userId } = self(req);
      await inbox.removePushToken(orgId, userId, req.body.token);
      res.status(204).send();
    },

    async listTemplates(req: Request, res: Response): Promise<void> {
      const { orgId } = orgWideTemplates(req);
      sendSuccess(res, 200, await templates.list(orgId));
    },

    async putTemplate(req: Request, res: Response): Promise<void> {
      const { orgId, userId } = orgWideTemplates(req);
      sendSuccess(
        res,
        200,
        await templates.put(orgId, userId, templateKey(req), req.body),
      );
    },

    async revertTemplate(req: Request, res: Response): Promise<void> {
      const { orgId } = orgWideTemplates(req);
      await templates.revert(orgId, templateKey(req));
      res.status(204).send();
    },

    async smsWebhook(req: Request, res: Response): Promise<void> {
      const raw = await readTextBody(
        req,
        WEBHOOK_MAX_BYTES,
        MessageKey.HTTP_PAYLOAD_TOO_LARGE,
      );
      const header = (name: string) => {
        const value = req.headers[name];
        return Array.isArray(value) ? value[0] : value;
      };
      sendSuccess(
        res,
        200,
        await webhook.handle(
          raw,
          header("x-bustrack-timestamp"),
          header("x-bustrack-signature"),
        ),
      );
    },
  };
}
