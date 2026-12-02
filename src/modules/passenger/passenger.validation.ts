import { z } from "zod";
import { normalizePhone, PHONE_E164 } from "../auth/index.js";
import {
  ATTENDANCE_EVENTS,
  ATTENDANCE_MAX_BATCH,
  PASSENGER_STATUSES,
  RELATIONS,
} from "./passenger.model.js";

/** Optional free text: trimmed, "" becomes null. */
const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === "" ? null : v));
const name = z.string().trim().min(1).max(120);
const date = z.iso.date();
export const phone = z
  .string()
  .transform(normalizePhone)
  .pipe(z.string().regex(PHONE_E164));
const email = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email())
  .pipe(z.string().max(254));
export const EXTERNAL_ID = /^[A-Za-z0-9][A-Za-z0-9_./-]{0,39}$/;
const externalId = z.string().trim().regex(EXTERNAL_ID);
const photoUrl = z.url({ protocol: /^https?$/ }).max(500);

const profilePatch = z
  .object({ grade: text(30).nullable(), section: text(30).nullable() })
  .partial()
  .strict();

export const createPassengerSchema = z.object({
  siteId: z.uuid(),
  externalId,
  firstName: name,
  lastName: text(120).nullable().optional(),
  photoUrl: photoUrl.nullable().optional(),
  profile: profilePatch.optional(),
  status: z.enum(PASSENGER_STATUSES).optional(),
});
export type CreatePassengerBody = z.infer<typeof createPassengerSchema>;

/** External id and site are fixed (attendance and imports key on them). */
export const updatePassengerSchema = z
  .object({
    firstName: name,
    lastName: text(120).nullable(),
    photoUrl: photoUrl.nullable(),
    photoFileId: z.uuid().nullable(),
    profile: profilePatch,
    status: z.enum(PASSENGER_STATUSES),
  })
  .partial()
  .strict();
export type UpdatePassengerBody = z.infer<typeof updatePassengerSchema>;

export const addGuardianSchema = z.object({
  name,
  phone,
  email: email.nullable().optional(),
  relation: z.enum(RELATIONS),
  isPrimary: z.boolean().optional(),
  receivesAlerts: z.boolean().optional(),
});
export type AddGuardianBody = z.infer<typeof addGuardianSchema>;

export const updateGuardianSchema = z
  .object({
    relation: z.enum(RELATIONS),
    isPrimary: z.boolean(),
    receivesAlerts: z.boolean(),
  })
  .partial()
  .strict();
export type UpdateGuardianBody = z.infer<typeof updateGuardianSchema>;

/** Each leg is a route and a stop on it; at least one leg. */
export const assignTransportSchema = z
  .object({
    pickupRouteId: z.uuid().optional(),
    pickupStopId: z.uuid().optional(),
    dropRouteId: z.uuid().optional(),
    dropStopId: z.uuid().optional(),
    validFrom: date,
    validTo: date.nullable().optional(),
  })
  .strict()
  .refine(
    (b) =>
      !b.pickupRouteId === !b.pickupStopId &&
      !b.dropRouteId === !b.dropStopId &&
      Boolean(b.pickupRouteId || b.dropRouteId) &&
      (!b.validTo || b.validTo >= b.validFrom),
  );
export type AssignTransportBody = z.infer<typeof assignTransportSchema>;

const mark = z.object({
  passengerId: z.uuid(),
  event: z.enum(ATTENDANCE_EVENTS),
  at: z.iso.datetime({ offset: true }).optional(),
  stopId: z.uuid().nullable().optional(),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
});
export type MarkInput = z.infer<typeof mark>;

export const markAttendanceSchema = mark;
export const markAttendanceBatchSchema = z.object({
  marks: z.array(mark).min(1).max(ATTENDANCE_MAX_BATCH),
});
export type MarkAttendanceBatchBody = z.infer<typeof markAttendanceBatchSchema>;
