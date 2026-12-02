import { z } from "zod";
import { normalizePhone, PHONE_E164 } from "../auth/index.js";
import { SITE_CODE_PATTERN, SITE_STATUSES } from "./site.model.js";

const name = z.string().trim().min(1).max(120);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === "" ? null : v));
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

/** An IANA zone the runtime knows (day boundaries are computed in it). */
export const timezone = z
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

const latitude = z.number().min(-90).max(90);
const longitude = z.number().min(-180).max(180);
const overspeed = z.number().int().min(1).max(200);

const contacts = z.object({
  name: optionalText(120).nullable().optional(),
  email: email.nullable().optional(),
  phone: phone.nullable().optional(),
});

const siteSettingsPatch = z.object({
  overspeedLimitKmh: overspeed.nullable().optional(),
  notificationDefaults: z
    .object({
      emailEnabled: z.boolean().nullable().optional(),
      smsEnabled: z.boolean().nullable().optional(),
      pushEnabled: z.boolean().nullable().optional(),
    })
    .optional(),
  showDriverPhone: z.boolean().nullable().optional(),
});

/** Latitude and longitude come together or not at all. */
const pairedCoordinates = (body: {
  latitude?: number | null;
  longitude?: number | null;
}) =>
  (body.latitude === undefined) === (body.longitude === undefined) &&
  (body.latitude === null) === (body.longitude === null);

export const createSiteSchema = z
  .object({
    name,
    code: z.string().trim().regex(SITE_CODE_PATTERN),
    board: optionalText(60).optional(),
    address: z.string().trim().min(1).max(500),
    latitude: latitude.optional(),
    longitude: longitude.optional(),
    timezone,
    contacts: contacts.optional(),
    settings: siteSettingsPatch.optional(),
  })
  .refine(pairedCoordinates);
export type CreateSiteBody = z.infer<typeof createSiteSchema>;

export const updateSiteSchema = z
  .object({
    name: name.optional(),
    board: optionalText(60).nullable().optional(),
    address: z.string().trim().min(1).max(500).optional(),
    latitude: latitude.nullable().optional(),
    longitude: longitude.nullable().optional(),
    timezone: timezone.optional(),
    status: z.enum(SITE_STATUSES).optional(),
    contacts: contacts.nullable().optional(),
    settings: siteSettingsPatch.optional(),
  })
  .refine(pairedCoordinates);
export type UpdateSiteBody = z.infer<typeof updateSiteSchema>;

export const createHolidaySchema = z.object({
  date: z.iso.date(),
  name: z.string().trim().max(120).optional(),
  suspendsTransport: z.boolean().optional(),
});
export type CreateHolidayBody = z.infer<typeof createHolidaySchema>;

export const updateOrganizationSchema = z.object({
  name: name.optional(),
  timezone: timezone.optional(),
  logoUrl: z
    .url({ protocol: /^https$/ })
    .max(2048)
    .nullable()
    .optional(),
  logoFileId: z.uuid().nullable().optional(),
  contactEmail: email.nullable().optional(),
  contactPhone: phone.nullable().optional(),
  defaultSettings: z
    .object({
      overspeedLimitKmh: overspeed.optional(),
      notificationDefaults: z
        .object({
          emailEnabled: z.boolean().optional(),
          smsEnabled: z.boolean().optional(),
          pushEnabled: z.boolean().optional(),
        })
        .optional(),
      showDriverPhone: z.boolean().optional(),
    })
    .optional(),
});
export type UpdateOrganizationBody = z.infer<typeof updateOrganizationSchema>;
