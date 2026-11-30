import { z } from "zod";
import { SUBSCRIPTION_CYCLES } from "./subscription.model.js";

const isoDate = z.iso.date();

export const changeSubscriptionSchema = z
  .object({
    planId: z.uuid(),
    cycle: z.enum(SUBSCRIPTION_CYCLES),
    startDate: isoDate,
    endDate: isoDate.nullable().optional(),
  })
  .refine((s) => !s.endDate || s.endDate >= s.startDate, {
    message: "endDate must not be before startDate",
  });
export type ChangeSubscriptionBody = z.infer<typeof changeSubscriptionSchema>;
