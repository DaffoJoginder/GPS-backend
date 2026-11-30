import { z } from "zod";
import { CHANNELS, SEVERITIES } from "../notification/index.js";
import { ALERT_STATUSES, ALERT_TYPES } from "./alert-types.js";

const list = <T extends readonly [string, ...string[]]>(values: T) =>
  z
    .string()
    .transform((s) =>
      s
        .split(",")
        .map((v) => v.trim())
        .filter(Boolean),
    )
    .pipe(z.array(z.enum(values)).min(1));
const isoDateTime = z
  .string()
  .refine((v) => !Number.isNaN(Date.parse(v)) && /\d{4}-\d{2}-\d{2}T/.test(v))
  .transform((v) => new Date(v));
const uuidList = z
  .string()
  .transform((s) =>
    s
      .split(",")
      .map((v) => v.trim())
      .filter(Boolean),
  )
  .pipe(z.array(z.string().uuid()).min(1));

export const listQuerySchema = z.object({
  status: list(ALERT_STATUSES).optional(),
  type: list(ALERT_TYPES).optional(),
  severity: list(SEVERITIES).optional(),
  siteId: uuidList.optional(),
  vehicleId: uuidList.optional(),
  from: isoDateTime.optional(),
  to: isoDateTime.optional(),
});
export type ListQuery = z.infer<typeof listQuerySchema>;

const note = z.string().trim().max(500).optional();
export const noteSchema = z.object({ note }).strict();

export const sosSchema = z
  .object({
    clientRequestId: z.string().uuid(),
    vehicleId: z.string().uuid().optional(),
    tripId: z.string().uuid().optional(),
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
    note,
  })
  .strict()
  .refine((v) => (v.lat === undefined) === (v.lng === undefined));
export type SosInput = z.infer<typeof sosSchema>;

const ruleFields = {
  enabled: z.boolean().optional(),
  threshold: z.number().int().nullable().optional(),
  durationSeconds: z.number().int().nullable().optional(),
  cooldownSeconds: z.number().int().min(0).max(86_400).optional(),
  severity: z.enum(SEVERITIES).nullable().optional(),
  channels: z.array(z.enum(CHANNELS)).max(4).optional(),
  notifyGuardians: z.boolean().optional(),
};
export const createRuleSchema = z
  .object({
    type: z.enum(ALERT_TYPES),
    siteId: z.string().uuid().nullable(),
    ...ruleFields,
  })
  .strict();
export const updateRuleSchema = z.object(ruleFields).strict();
export type CreateRuleInput = z.infer<typeof createRuleSchema>;
export type UpdateRuleInput = z.infer<typeof updateRuleSchema>;
export const rulesQuerySchema = z.object({
  siteId: z.string().uuid().optional(),
});
