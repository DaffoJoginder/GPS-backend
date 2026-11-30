import { z } from "zod";

const isoDateTime = z
  .string()
  .refine(
    (value) =>
      !Number.isNaN(Date.parse(value)) && /\d{4}-\d{2}-\d{2}T/.test(value),
  );
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const uuid = z.string().uuid();

export const liveQuerySchema = z.object({ siteId: uuid.optional() });
export const historyQuerySchema = z.object({
  from: isoDateTime,
  to: isoDateTime,
});
export const distanceQuerySchema = z.object({
  from: isoDate.optional(),
  to: isoDate.optional(),
});
