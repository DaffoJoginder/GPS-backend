import { z } from "zod";
import { CHANNELS, PUSH_PLATFORMS } from "./notification.model.js";

export const listQuerySchema = z.object({
  unread: z.enum(["true", "false"]).optional(),
});

export const preferencesSchema = z.object({
  events: z
    .array(
      z.object({
        eventCode: z.string().min(1).max(64),
        channels: z.partialRecord(z.enum(CHANNELS), z.boolean()),
      }),
    )
    .max(50),
});
export type PreferencesInput = z.infer<typeof preferencesSchema>;

export const pushTokenSchema = z.object({
  token: z.string().trim().min(8).max(4096),
  platform: z.enum(PUSH_PLATFORMS),
});
export const pushTokenRemoveSchema = z.object({
  token: z.string().trim().min(1).max(4096),
});

export const templateSchema = z.object({
  subject: z.string().trim().min(1).max(200).nullable().optional(),
  body: z.string().trim().min(1).max(2000),
});
export type TemplateInput = z.infer<typeof templateSchema>;

/** The SMS provider's delivery callback (after the signature check). */
export const smsStatusSchema = z.object({
  messageId: z.string().min(1).max(200),
  status: z.string().min(1).max(40),
});
