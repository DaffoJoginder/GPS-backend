import { z } from "zod";
import { INVOICE_STATUSES } from "./invoice.model.js";

const date = z.iso.date();

export const createInvoiceSchema = z
  .object({
    subtotalMinor: z.number().int().min(0).max(1e12),
    taxMinor: z.number().int().min(0).max(1e12).default(0),
    currency: z
      .string()
      .regex(/^[A-Z]{3}$/)
      .default("INR"),
    description: z.string().trim().max(200).optional(),
    periodStart: date.optional(),
    periodEnd: date.optional(),
    dueDate: date,
  })
  .strict()
  .refine(
    (b) => !b.periodStart || !b.periodEnd || b.periodEnd >= b.periodStart,
    { path: ["periodEnd"] },
  );
export type CreateInvoiceBody = z.infer<typeof createInvoiceSchema>;

export const markPaidSchema = z.preprocess(
  (body) => body ?? {},
  z.object({ reference: z.string().trim().max(100).optional() }).strict(),
);
export type MarkPaidBody = z.infer<typeof markPaidSchema>;

const csv = (allowed: readonly string[]) =>
  z
    .string()
    .transform((v) =>
      v
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    )
    .pipe(z.array(z.enum(allowed as [string, ...string[]])));

export const invoiceListSchema = z.object({
  status: csv(INVOICE_STATUSES).optional(),
  organizationId: z.uuid().optional(),
});
