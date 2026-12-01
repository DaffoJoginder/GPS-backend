import type { Request, Response } from "express";
import { getActor } from "../../../../core/authorization/index.js";
import {
  HttpError,
  parseListQuery,
  sendSuccess,
} from "../../../../core/http/index.js";
import { MessageKey } from "../../../../i18n/message-keys.js";
import { uuidParam } from "../../platform.http.js";
import type { OrganizationsService } from "../organization.service.js";
import {
  organizationOptionsQuerySchema,
  type CreateOrganizationBody,
  type OrganizationStatusBody,
  type UpdateOrganizationBody,
} from "../organization.validation.js";

const orgId = (req: Request) =>
  uuidParam(req, "id", MessageKey.PLATFORM_ORG_NOT_FOUND);

export function createOrganizationController(orgs: OrganizationsService) {
  return {
    async list(req: Request, res: Response): Promise<void> {
      const query = parseListQuery(req, { filterKeys: ["status", "industry"] });
      const result = await orgs.list(query);
      sendSuccess(res, 200, result.data, result.meta);
    },

    async options(req: Request, res: Response): Promise<void> {
      const parsed = organizationOptionsQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new HttpError(400, MessageKey.PLATFORM_INVALID_REQUEST);
      }
      sendSuccess(res, 200, await orgs.options(parsed.data));
    },

    async get(req: Request, res: Response): Promise<void> {
      sendSuccess(res, 200, await orgs.detail(orgId(req)));
    },

    async create(req: Request, res: Response): Promise<void> {
      sendSuccess(
        res,
        201,
        await orgs.create(
          getActor(req).userId,
          req.body as CreateOrganizationBody,
        ),
      );
    },

    async update(req: Request, res: Response): Promise<void> {
      sendSuccess(
        res,
        200,
        await orgs.update(orgId(req), req.body as UpdateOrganizationBody),
      );
    },

    async changeStatus(req: Request, res: Response): Promise<void> {
      sendSuccess(
        res,
        200,
        await orgs.changeStatus(
          getActor(req).userId,
          orgId(req),
          req.body as OrganizationStatusBody,
        ),
      );
    },
  };
}
