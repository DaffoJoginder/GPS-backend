import type { Request, Response } from "express";
import { getActor } from "../../../../core/authorization/index.js";
import { parseListQuery, sendSuccess } from "../../../../core/http/index.js";
import { MessageKey } from "../../../../i18n/message-keys.js";
import { uuidParam } from "../../platform.http.js";
import type { PlatformUsersService } from "../platform-user.service.js";
import type {
  InvitePlatformUserBody,
  PlatformUserStatusBody,
  UpdatePlatformUserBody,
} from "../platform-user.validation.js";

const userId = (req: Request) =>
  uuidParam(req, "id", MessageKey.PLATFORM_USER_NOT_FOUND);

export function createPlatformUserController(users: PlatformUsersService) {
  return {
    async list(req: Request, res: Response): Promise<void> {
      const query = parseListQuery(req, { filterKeys: ["status", "role"] });
      const result = await users.list(query);
      sendSuccess(res, 200, result.data, result.meta);
    },

    async get(req: Request, res: Response): Promise<void> {
      sendSuccess(res, 200, await users.detail(userId(req)));
    },

    async invite(req: Request, res: Response): Promise<void> {
      sendSuccess(
        res,
        201,
        await users.invite(req.body as InvitePlatformUserBody),
      );
    },

    async update(req: Request, res: Response): Promise<void> {
      sendSuccess(
        res,
        200,
        await users.update(
          getActor(req),
          userId(req),
          req.body as UpdatePlatformUserBody,
        ),
      );
    },

    async setStatus(req: Request, res: Response): Promise<void> {
      sendSuccess(
        res,
        200,
        await users.setStatus(
          getActor(req),
          userId(req),
          req.body as PlatformUserStatusBody,
        ),
      );
    },

    async resendInvite(req: Request, res: Response): Promise<void> {
      await users.resendInvite(userId(req));
      res.status(204).send();
    },
  };
}
