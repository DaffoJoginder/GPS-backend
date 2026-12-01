import { z } from "zod";
import { HISTORY_DEFAULT_DAYS, HISTORY_MAX_DAYS } from "./parent.model.js";

/** `?days=` of the history endpoint: 1–30, default 14. */
export const historyQuerySchema = z.object({
  days: z.coerce
    .number()
    .int()
    .min(1)
    .max(HISTORY_MAX_DAYS)
    .default(HISTORY_DEFAULT_DAYS),
});
