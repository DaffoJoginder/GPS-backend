import { z } from "zod";
import { normalizePhone, PHONE_E164 } from "../auth/index.js";

const name = z.string().trim().min(1).max(120);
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
const permissionCodes = z.array(z.string().min(1).max(64)).max(200);

export const roleAssignmentSchema = z
  .object({
    roleId: z.uuid(),
    scope: z.enum(["ORG", "SITE"]),
    siteIds: z.array(z.uuid()).max(500).optional(),
    validFrom: z.iso.datetime({ offset: true }).optional().nullable(),
    validUntil: z.iso.datetime({ offset: true }).optional().nullable(),
  })
  .refine(
    (a) =>
      !a.validFrom ||
      !a.validUntil ||
      new Date(a.validFrom) < new Date(a.validUntil),
    "validFrom must be before validUntil",
  );
export type RoleAssignmentBody = z.infer<typeof roleAssignmentSchema>;

const roleAssignments = z.array(roleAssignmentSchema).min(1).max(20);

export const inviteUserSchema = z
  .object({
    name,
    email: email.optional(),
    phone: phone.optional(),
    roleAssignments,
  })
  .refine((u) => u.email || u.phone, "email or phone is required");
export type InviteUserBody = z.infer<typeof inviteUserSchema>;

export const updateUserSchema = z
  .object({
    name: name.optional(),
    email: email.nullable().optional(),
    phone: phone.nullable().optional(),
    preferredLanguage: z
      .string()
      .regex(/^[a-z]{2}(-[A-Z]{2})?$/)
      .optional(),
  })
  .refine((u) => Object.keys(u).length > 0, "nothing to update");
export type UpdateUserBody = z.infer<typeof updateUserSchema>;

export const userStatusSchema = z.object({
  action: z.enum(["ACTIVATE", "DEACTIVATE"]),
});
export type UserStatusBody = z.infer<typeof userStatusSchema>;

export const replaceRolesSchema = z.object({ roleAssignments });
export type ReplaceRolesBody = z.infer<typeof replaceRolesSchema>;

export const createRoleSchema = z.object({
  name,
  permissionCodes: permissionCodes.min(1),
});
export type CreateRoleBody = z.infer<typeof createRoleSchema>;

export const updateRoleSchema = z
  .object({
    name: name.optional(),
    permissionCodes: permissionCodes.min(1).optional(),
  })
  .refine(
    (r) => r.name !== undefined || r.permissionCodes !== undefined,
    "nothing to update",
  );
export type UpdateRoleBody = z.infer<typeof updateRoleSchema>;

export const cloneRoleSchema = z.object({ name });
export type CloneRoleBody = z.infer<typeof cloneRoleSchema>;
