import type { Request, Response } from "express";
import { getActor } from "../../../core/authorization/index.js";
import {
  parseListQuery,
  sendSuccess,
  uuidParam,
} from "../../../core/http/index.js";
import { MessageKey } from "../../../i18n/message-keys.js";
import type { OrganizationProfileService } from "../organization.service.js";
import type { SitesService } from "../site.service.js";
import type {
  CreateHolidayBody,
  CreateSiteBody,
  UpdateOrganizationBody,
  UpdateSiteBody,
} from "../site.validation.js";

const siteId = (req: Request) =>
  uuidParam(req, "id", MessageKey.SITE_NOT_FOUND);

export function createSiteController(deps: {
  sites: SitesService;
  organization: OrganizationProfileService;
}) {
  const { sites, organization } = deps;
  return {
    async list(req: Request, res: Response): Promise<void> {
      const query = parseListQuery(req, { filterKeys: ["status"] });
      const result = await sites.list(getActor(req), query);
      sendSuccess(res, 200, result.data, result.meta);
    },

    async options(req: Request, res: Response): Promise<void> {
      const permission =
        typeof req.query.permission === "string" ? req.query.permission : "";
      sendSuccess(res, 200, await sites.options(getActor(req), permission));
    },

    async geocode(req: Request, res: Response): Promise<void> {
      const q = typeof req.query.q === "string" ? req.query.q : "";
      sendSuccess(res, 200, await sites.geocode(getActor(req), q));
    },

    async detail(req: Request, res: Response): Promise<void> {
      sendSuccess(res, 200, await sites.detail(getActor(req), siteId(req)));
    },

    async create(req: Request, res: Response): Promise<void> {
      sendSuccess(
        res,
        201,
        await sites.create(getActor(req), req.body as CreateSiteBody),
      );
    },

    async update(req: Request, res: Response): Promise<void> {
      sendSuccess(
        res,
        200,
        await sites.update(
          getActor(req),
          siteId(req),
          req.body as UpdateSiteBody,
        ),
      );
    },

    async remove(req: Request, res: Response): Promise<void> {
      await sites.remove(getActor(req), siteId(req));
      res.status(204).send();
    },

    async holidays(req: Request, res: Response): Promise<void> {
      sendSuccess(res, 200, await sites.holidays(getActor(req), siteId(req)));
    },

    async addHoliday(req: Request, res: Response): Promise<void> {
      sendSuccess(
        res,
        201,
        await sites.addHoliday(
          getActor(req),
          siteId(req),
          req.body as CreateHolidayBody,
        ),
      );
    },

    async removeHoliday(req: Request, res: Response): Promise<void> {
      await sites.removeHoliday(
        getActor(req),
        siteId(req),
        uuidParam(req, "holidayId", MessageKey.SITE_HOLIDAY_NOT_FOUND),
      );
      res.status(204).send();
    },

    async getOrganization(req: Request, res: Response): Promise<void> {
      sendSuccess(res, 200, await organization.get(getActor(req)));
    },

    async updateOrganization(req: Request, res: Response): Promise<void> {
      sendSuccess(
        res,
        200,
        await organization.update(
          getActor(req),
          req.body as UpdateOrganizationBody,
        ),
      );
    },
  };
}
