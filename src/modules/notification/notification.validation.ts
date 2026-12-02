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

/**
 * A browser registers its PushSubscription (endpoint as `token`, plus the
 * encryption keys); a native app its FCM registration token, no keys.
 */
/** Platform is accepted in any case ("WEB", "web") and stored lowercase. */
const lowerPlatform = (value: unknown) =>
  value && typeof value === "object" && "platform" in value
    ? {
        ...value,
        platform:
          typeof value.platform === "string"
            ? value.platform.toLowerCase()
            : value.platform,
      }
    : value;

const pushTokenUnion = z.discriminatedUnion("platform", [
  z.object({
    platform: z.literal("web"),
    token: z.url({ protocol: /^https$/ }).max(4096),
    keys: z.object({
      p256dh: z.string().trim().min(1).max(512),
      auth: z.string().trim().min(1).max(512),
    }),
  }),
  z
    .object({
      platform: z.enum(
        PUSH_PLATFORMS.filter((p) => p !== "web") as ["android", "ios"],
      ),
      token: z.string().trim().min(8).max(4096),
    })
    .strict(),
]);
export const pushTokenSchema = z.preprocess(lowerPlatform, pushTokenUnion);
export type PushTokenInput = z.infer<typeof pushTokenUnion>;
export const pushTokenRemoveSchema = z.object({
  token: z.string().trim().min(1).max(4096),
});

export const templateSchema = z.object({
  subject: z.string().trim().min(1).max(200).nullable().optional(),
  body: z.string().trim().min(1).max(2000),
  /** India DLT template id (exactly 19 digits); SMS templates only. */
  dltTemplateId: z
    .string()
    .regex(/^\d{19}$/)
    .nullable()
    .optional(),
});
export type TemplateInput = z.infer<typeof templateSchema>;

/** The SMS provider's delivery callback (after the signature check). */
export const smsStatusSchema = z.object({
  messageId: z.string().min(1).max(200),
  status: z.string().min(1).max(40),
});
