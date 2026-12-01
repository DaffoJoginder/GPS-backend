import { z } from "zod";
import { FEATURE_KEYS, INDUSTRIES } from "../../../core/authorization/index.js";

const limit = z.number().int().min(0).max(1_000_000).nullable();

export const planLimitsSchema = z.object({
  sites: limit,
  vehicles: limit,
  passengers: limit,
  users: z.number().int().min(1).max(1_000_000).nullable(),
});

const planFields = {
  name: z.string().trim().min(1).max(80),
  industry: z.enum(INDUSTRIES).nullable(),
  limits: planLimitsSchema,
  smsCredits: z.number().int().min(0).max(10_000_000),
  retentionDays: z.number().int().min(1).max(3650),
  featureKeys: z
    .array(z.enum(FEATURE_KEYS))
    .max(FEATURE_KEYS.length)
    .transform((keys) => [...new Set(keys)].sort()),
  isActive: z.boolean(),
};

export const createPlanSchema = z.object({
  ...planFields,
  industry: planFields.industry.optional().default(null),
  smsCredits: planFields.smsCredits.optional().default(0),
  retentionDays: planFields.retentionDays.optional().default(90),
  isActive: planFields.isActive.optional().default(true),
});
export type CreatePlanBody = z.infer<typeof createPlanSchema>;

export const updatePlanSchema = z
  .object({
    name: planFields.name.optional(),
    industry: planFields.industry.optional(),
    limits: planLimitsSchema.partial().optional(),
    smsCredits: planFields.smsCredits.optional(),
    retentionDays: planFields.retentionDays.optional(),
    featureKeys: planFields.featureKeys.optional(),
    isActive: planFields.isActive.optional(),
  })
  .refine((p) => Object.keys(p).length > 0, "nothing to update");
export type UpdatePlanBody = z.infer<typeof updatePlanSchema>;
