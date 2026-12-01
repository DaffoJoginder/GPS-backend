import { z } from "zod";
import {
  INDUSTRIES,
  INDUSTRY_MODULES,
} from "../../../core/authorization/index.js";
import { normalizePhone, PHONE_E164 } from "../../auth/index.js";
import { ORG_STATUS_ACTIONS } from "./organization.model.js";

const email = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email())
  .pipe(z.string().max(254));
const phone = z
  .string()
  .transform(normalizePhone)
  .pipe(z.string().regex(PHONE_E164));
const name = z.string().trim().min(1).max(120);

/** An IANA zone the runtime knows (day boundaries are computed in it). */
const timezone = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .refine((zone) => {
    try {
      new Intl.DateTimeFormat("en", { timeZone: zone });
      return true;
    } catch {
      return false;
    }
  }, "unknown time zone");

export const createOrganizationSchema = z.object({
  name,
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9-]{3,30}$/),
  industry: z.enum(INDUSTRIES).optional().default("SCHOOL"),
  timezone: timezone.optional().default("Asia/Kolkata"),
  contactEmail: email,
  contactPhone: phone.optional(),
  planId: z.uuid(),
  /** The first Org Admin, invited by email. */
  admin: z.object({ name, email, phone: phone.optional() }),
});
export type CreateOrganizationBody = z.infer<typeof createOrganizationSchema>;

export const updateOrganizationSchema = z
  .object({
    name: name.optional(),
    timezone: timezone.optional(),
    contactEmail: email.nullable().optional(),
    contactPhone: phone.nullable().optional(),
    enabledModules: z
      .array(z.enum(INDUSTRY_MODULES))
      .min(1)
      .transform((m) => [...new Set(m)])
      .optional(),
  })
  .refine((o) => Object.keys(o).length > 0, "nothing to update");
export type UpdateOrganizationBody = z.infer<typeof updateOrganizationSchema>;

export const organizationStatusSchema = z
  .object({
    action: z.enum(ORG_STATUS_ACTIONS),
    reason: z.string().trim().max(500).optional(),
    /** Cancelling needs an explicit confirmation. */
    confirm: z.literal(true).optional(),
  })
  .refine((s) => s.action !== "CANCEL" || s.confirm === true, {
    message: "cancelling needs confirm: true",
  });
export type OrganizationStatusBody = z.infer<typeof organizationStatusSchema>;

export const organizationOptionsQuerySchema = z.object({
  search: z
    .string()
    .trim()
    .max(120)
    .optional()
    .transform((v) => (v ? v : undefined)),
  limit: z.coerce.number().int().min(1).max(50).optional().default(20),
});
export type OrganizationOptionsQuery = z.infer<
  typeof organizationOptionsQuerySchema
>;
