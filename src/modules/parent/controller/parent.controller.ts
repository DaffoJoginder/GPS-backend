import type { Request, Response } from "express";
import { getActor } from "../../../core/authorization/index.js";
import { HttpError, sendSuccess, uuidParam } from "../../../core/http/index.js";
import { MessageKey } from "../../../i18n/message-keys.js";
import type { ParentService } from "../parent.service.js";
import { historyQuerySchema } from "../parent.validation.js";

const childId = (req: Request) =>
  uuidParam(req, "id", MessageKey.PARENT_CHILD_NOT_FOUND);

export function createParentController(parent: ParentService) {
  return {
    async children(req: Request, res: Response): Promise<void> {
      sendSuccess(res, 200, await parent.children(getActor(req)));
    },

    async child(req: Request, res: Response): Promise<void> {
      sendSuccess(res, 200, await parent.child(getActor(req), childId(req)));
    },

    async live(req: Request, res: Response): Promise<void> {
      sendSuccess(
        res,
        200,
        await parent.childLive(getActor(req), childId(req)),
      );
    },

    async history(req: Request, res: Response): Promise<void> {
      const id = childId(req);
      const query = historyQuerySchema.safeParse(req.query);
      if (!query.success) {
        throw new HttpError(400, MessageKey.PARENT_INVALID_REQUEST);
      }
      sendSuccess(
        res,
        200,
        await parent.history(getActor(req), id, query.data.days),
      );
    },
  };
}
