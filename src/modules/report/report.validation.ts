import { z } from "zod";
import { ALERT_STATUSES, ALERT_TYPES } from "../alert/index.js";

const date = z.iso.date();

/** Report parameters, from a query string (preview) or a JSON body (export). */
export const reportParamsSchema = z.object({
  from: date.optional(),
  to: date.optional(),
  siteId: z.uuid().optional(),
  routeId: z.uuid().optional(),
  vehicleId: z.uuid().optional(),
  type: z.enum(ALERT_TYPES).optional(),
  status: z.enum(ALERT_STATUSES).optional(),
});

export const exportBodySchema = reportParamsSchema
  .extend({ format: z.string().default("csv") })
  .strict();
export type ExportBody = z.infer<typeof exportBodySchema>;
