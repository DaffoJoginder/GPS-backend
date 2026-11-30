import { z } from "zod";
import { normalizePhone, PHONE_E164 } from "./identifier.js";

const orgSlug = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9-]{3,30}$/);
const identifier = z.string().trim().min(3).max(254);
// Login accepts any password up to the max; the strength rule applies when one is set.
const password = z.string().min(1).max(128);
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

export const loginSchema = z.object({ orgSlug, identifier, password });
export type LoginBody = z.infer<typeof loginSchema>;

export const platformLoginSchema = z.object({ email, password });
export type PlatformLoginBody = z.infer<typeof platformLoginSchema>;

export const otpRequestSchema = z.object({ orgSlug, phone });
export type OtpRequestBody = z.infer<typeof otpRequestSchema>;

export const otpVerifySchema = z.object({
  requestId: z.uuid(),
  code: z.string().regex(/^\d{6}$/),
});
export type OtpVerifyBody = z.infer<typeof otpVerifySchema>;

export const forgotPasswordSchema = z.object({ orgSlug, identifier });
export type ForgotPasswordBody = z.infer<typeof forgotPasswordSchema>;

export const platformForgotPasswordSchema = z.object({ email });
export type PlatformForgotPasswordBody = z.infer<
  typeof platformForgotPasswordSchema
>;

/** Reset and invite-accept: a token from a link plus the new password. */
export const tokenPasswordSchema = z.object({
  token: z.string().min(16).max(256),
  password: z.string().max(128),
});
export type TokenPasswordBody = z.infer<typeof tokenPasswordSchema>;
