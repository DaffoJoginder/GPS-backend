import type { Request, Response } from "express";
import { getActor } from "../../../../core/authorization/index.js";
import {
  HttpError,
  parseListQuery,
  sendSuccess,
} from "../../../../core/http/index.js";
import { MessageKey } from "../../../../i18n/message-keys.js";
import { uuidParam } from "../../platform.http.js";
import type { InvoicesService } from "../invoice.service.js";
import {
  invoiceListSchema,
  type CreateInvoiceBody,
  type MarkPaidBody,
} from "../invoice.validation.js";

const invoiceId = (req: Request) =>
  uuidParam(req, "id", MessageKey.BILLING_INVOICE_NOT_FOUND);

export function createInvoiceController(invoices: InvoicesService) {
  return {
    async list(req: Request, res: Response): Promise<void> {
      const parsed = invoiceListSchema.safeParse(req.query);
      if (!parsed.success) {
        throw new HttpError(400, MessageKey.BILLING_INVALID_REQUEST);
      }
      const { page, pageSize } = parseListQuery(req, { filterKeys: [] });
      const result = await invoices.list(parsed.data, page, pageSize);
      sendSuccess(res, 200, result.data, result.meta);
    },

    async get(req: Request, res: Response): Promise<void> {
      sendSuccess(res, 200, await invoices.get(invoiceId(req)));
    },

    async issue(req: Request, res: Response): Promise<void> {
      sendSuccess(
        res,
        201,
        await invoices.issue(
          getActor(req).userId,
          uuidParam(req, "id", MessageKey.PLATFORM_ORG_NOT_FOUND),
          req.body as CreateInvoiceBody,
        ),
      );
    },

    async markPaid(req: Request, res: Response): Promise<void> {
      const id = invoiceId(req);
      sendSuccess(
        res,
        200,
        await invoices.settle(
          getActor(req).userId,
          id,
          "PAID",
          (req.body as MarkPaidBody).reference,
        ),
      );
    },

    async void(req: Request, res: Response): Promise<void> {
      const id = invoiceId(req);
      sendSuccess(
        res,
        200,
        await invoices.settle(getActor(req).userId, id, "VOID"),
      );
    },
  };
}
