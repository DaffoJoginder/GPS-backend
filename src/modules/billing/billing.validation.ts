import { z } from "zod";
import { INVOICE_STATUSES } from "../platform/index.js";

export const invoiceQuerySchema = z.object({
  status: z
    .string()
    .transform((v) =>
      v
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    )
    .pipe(z.array(z.enum(INVOICE_STATUSES)))
    .optional(),
});
