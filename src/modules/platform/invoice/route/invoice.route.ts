import { Router } from "express";
import type { AuthGuards } from "../../../../core/authorization/index.js";
import { validateBody } from "../../../../core/validation/index.js";
import { MessageKey } from "../../../../i18n/message-keys.js";
import { createInvoiceController } from "../controller/index.js";
import type { InvoicesService } from "../invoice.service.js";
import { createInvoiceSchema, markPaidSchema } from "../invoice.validation.js";

/** /api/platform/invoices — platform.billing.manage. */
export function createInvoiceRouter(
  guards: AuthGuards,
  invoices: InvoicesService,
): Router {
  const controller = createInvoiceController(invoices);
  const billing = guards.requirePermission("platform.billing.manage");
  const router = Router();
  router.get("/", billing, controller.list);
  router.get("/:id", billing, controller.get);
  router.post(
    "/:id/mark-paid",
    billing,
    validateBody(markPaidSchema, MessageKey.BILLING_INVALID_REQUEST),
    controller.markPaid,
  );
  router.post("/:id/void", billing, controller.void);
  return router;
}

/** POST /api/platform/organizations/:id/invoices — issue one for that organisation. */
export function createOrgInvoiceRouter(
  guards: AuthGuards,
  invoices: InvoicesService,
): Router {
  const controller = createInvoiceController(invoices);
  const router = Router({ mergeParams: true });
  router.post(
    "/",
    guards.requirePermission("platform.billing.manage"),
    validateBody(createInvoiceSchema, MessageKey.BILLING_INVALID_REQUEST),
    controller.issue,
  );
  return router;
}
