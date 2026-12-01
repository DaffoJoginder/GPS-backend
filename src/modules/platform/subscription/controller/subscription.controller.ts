import type { Request, Response } from "express";
import { getActor } from "../../../../core/authorization/index.js";
import { sendSuccess } from "../../../../core/http/index.js";
import { MessageKey } from "../../../../i18n/message-keys.js";
import { uuidParam } from "../../platform.http.js";
import type { SubscriptionsService } from "../subscription.service.js";
import type { ChangeSubscriptionBody } from "../subscription.validation.js";

const orgId = (req: Request) =>
  uuidParam(req, "id", MessageKey.PLATFORM_ORG_NOT_FOUND);

export function createSubscriptionController(
  subscriptions: SubscriptionsService,
) {
  return {
    async history(req: Request, res: Response): Promise<void> {
      sendSuccess(res, 200, await subscriptions.history(orgId(req)));
    },

    async change(req: Request, res: Response): Promise<void> {
      sendSuccess(
        res,
        201,
        await subscriptions.change(
          getActor(req).userId,
          orgId(req),
          req.body as ChangeSubscriptionBody,
        ),
      );
    },
  };
}
