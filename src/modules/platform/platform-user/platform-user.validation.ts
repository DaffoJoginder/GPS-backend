import { z } from "zod";
import { PLATFORM_ROLES } from "../../../core/authorization/index.js";

const name = z.string().trim().min(1).max(120);

export const invitePlatformUserSchema = z.object({
  name,
  email: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.email())
    .pipe(z.string().max(254)),
  role: z.enum(PLATFORM_ROLES),
});
export type InvitePlatformUserBody = z.infer<typeof invitePlatformUserSchema>;

/** Email is the sign-in identity and isn't changed here. */
export const updatePlatformUserSchema = z
  .object({ name: name.optional(), role: z.enum(PLATFORM_ROLES).optional() })
  .refine((u) => Object.keys(u).length > 0, "nothing to update");
export type UpdatePlatformUserBody = z.infer<typeof updatePlatformUserSchema>;

export const platformUserStatusSchema = z.object({
  action: z.enum(["ACTIVATE", "DEACTIVATE"]),
});
export type PlatformUserStatusBody = z.infer<typeof platformUserStatusSchema>;
