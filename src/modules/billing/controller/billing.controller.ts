import type { Request, Response } from "express";
import { getActor } from "../../../core/authorization/index.js";
import {
  HttpError,
  parseListQuery,
  sendSuccess,
  uuidParam,
} from "../../../core/http/index.js";
import { MessageKey } from "../../../i18n/message-keys.js";
import type { BillingService } from "../billing.service.js";
import { invoiceQuerySchema } from "../billing.validation.js";

export function createBillingController(billing: BillingService) {
  return {
    async summary(req: Request, res: Response): Promise<void> {
      sendSuccess(res, 200, await billing.summary(getActor(req)));
    },

    async banner(req: Request, res: Response): Promise<void> {
      sendSuccess(res, 200, await billing.banner(getActor(req)));
    },

    async invoices(req: Request, res: Response): Promise<void> {
      const parsed = invoiceQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new HttpError(400, MessageKey.BILLING_INVALID_REQUEST);
      }
      const { page, pageSize } = parseListQuery(req, { filterKeys: [] });
      const result = await billing.invoices(
        getActor(req),
        parsed.data.status,
        page,
        pageSize,
      );
      sendSuccess(res, 200, result.data, result.meta);
    },

    async invoice(req: Request, res: Response): Promise<void> {
      sendSuccess(
        res,
        200,
        await billing.invoice(
          getActor(req),
          uuidParam(req, "id", MessageKey.BILLING_INVOICE_NOT_FOUND),
        ),
      );
    },

    /** Online payment needs a provider (Razorpay/Stripe) that isn't integrated: always 501. */
    async checkout(): Promise<void> {
      throw new HttpError(501, MessageKey.BILLING_PAYMENTS_UNAVAILABLE);
    },
  };
}
