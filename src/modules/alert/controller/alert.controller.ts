import type { Request, Response } from "express";
import { getActor } from "../../../core/authorization/index.js";
import {
  HttpError,
  parseListQuery,
  sendSuccess,
  uuidParam,
} from "../../../core/http/index.js";
import { MessageKey } from "../../../i18n/message-keys.js";
import type { AlertService } from "../alert.service.js";
import { listQuerySchema, rulesQuerySchema } from "../alert.validation.js";
import type { RuleService } from "../rule.service.js";

const alertId = (req: Request) =>
  uuidParam(req, "id", MessageKey.ALERT_NOT_FOUND);
const ruleId = (req: Request) =>
  uuidParam(req, "id", MessageKey.ALERT_RULE_NOT_FOUND);

export function createAlertController(
  alerts: AlertService,
  rules: RuleService,
) {
  return {
    async list(req: Request, res: Response): Promise<void> {
      const parsed = listQuerySchema.safeParse(req.query);
      if (!parsed.success)
        throw new HttpError(400, MessageKey.ALERT_INVALID_REQUEST);
      const { page, pageSize } = parseListQuery(req, { filterKeys: [] });
      const result = await alerts.list(
        getActor(req),
        parsed.data,
        page,
        pageSize,
      );
      sendSuccess(res, 200, result.data, result.meta);
    },

    async get(req: Request, res: Response): Promise<void> {
      sendSuccess(res, 200, await alerts.get(getActor(req), alertId(req)));
    },

    async acknowledge(req: Request, res: Response): Promise<void> {
      const id = alertId(req);
      sendSuccess(
        res,
        200,
        await alerts.acknowledge(getActor(req), id, req.body?.note),
      );
    },

    async resolve(req: Request, res: Response): Promise<void> {
      const id = alertId(req);
      sendSuccess(
        res,
        200,
        await alerts.resolve(getActor(req), id, req.body?.note),
      );
    },

    async sos(req: Request, res: Response): Promise<void> {
      const { alert, created } = await alerts.sos(getActor(req), req.body);
      sendSuccess(res, created ? 201 : 200, alert);
    },

    async listRules(req: Request, res: Response): Promise<void> {
      const parsed = rulesQuerySchema.safeParse(req.query);
      if (!parsed.success)
        throw new HttpError(400, MessageKey.ALERT_INVALID_REQUEST);
      sendSuccess(
        res,
        200,
        await rules.list(getActor(req), parsed.data.siteId),
      );
    },

    async createRule(req: Request, res: Response): Promise<void> {
      sendSuccess(res, 201, await rules.create(getActor(req), req.body));
    },

    async updateRule(req: Request, res: Response): Promise<void> {
      const id = ruleId(req);
      sendSuccess(res, 200, await rules.update(getActor(req), id, req.body));
    },

    async deleteRule(req: Request, res: Response): Promise<void> {
      await rules.remove(getActor(req), ruleId(req));
      res.status(204).send();
    },
  };
}
