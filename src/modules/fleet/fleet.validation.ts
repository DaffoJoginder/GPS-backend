import { z } from "zod";
import { normalizePhone, PHONE_E164 } from "../auth/index.js";
import {
  CREW_ROLES,
  normalizeRegistration,
  REGISTRATION_PATTERN,
  STAFF_KINDS,
  STAFF_STATUSES,
  VEHICLE_STATUSES,
} from "./fleet.model.js";

/** Optional free text: trimmed, "" becomes null. */
const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === "" ? null : v));
const name = z.string().trim().min(1).max(120);
const phone = z
  .string()
  .transform(normalizePhone)
  .pipe(z.string().regex(PHONE_E164));
const email = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email())
  .pipe(z.string().max(254));
const date = z.iso.date();

const vehicleFields = {
  type: z.string().trim().min(1).max(30).toUpperCase(),
  siteId: z.uuid().nullable(),
  make: text(60).nullable(),
  model: text(60).nullable(),
  year: z.number().int().min(1950).max(2100).nullable(),
  seatingCapacity: z.number().int().min(1).max(200),
  colour: text(30).nullable(),
  fuel: text(30).nullable(),
  overspeedLimitKmh: z.number().int().min(1).max(200).nullable(),
  status: z.enum(VEHICLE_STATUSES),
};

export const createVehicleSchema = z.object({
  registrationNumber: z
    .string()
    .transform(normalizeRegistration)
    .pipe(z.string().regex(REGISTRATION_PATTERN)),
  type: vehicleFields.type,
  siteId: vehicleFields.siteId.optional(),
  make: vehicleFields.make.optional(),
  model: vehicleFields.model.optional(),
  year: vehicleFields.year.optional(),
  seatingCapacity: vehicleFields.seatingCapacity,
  colour: vehicleFields.colour.optional(),
  fuel: vehicleFields.fuel.optional(),
  overspeedLimitKmh: vehicleFields.overspeedLimitKmh.optional(),
  status: vehicleFields.status.optional(),
});
export type CreateVehicleBody = z.infer<typeof createVehicleSchema>;

/** The registration number is fixed once created (it keys the vehicle's history). */
export const updateVehicleSchema = z.object(vehicleFields).partial().strict();
export type UpdateVehicleBody = z.infer<typeof updateVehicleSchema>;

export const installDeviceSchema = z.object({ deviceId: z.uuid() });
export type InstallDeviceBody = z.infer<typeof installDeviceSchema>;

const staffFields = {
  name,
  phone,
  email: email.nullable(),
  siteId: z.uuid().nullable(),
  userId: z.uuid().nullable(),
  licenceNumber: text(40).nullable(),
  licenceExpiry: date.nullable(),
  joiningDate: date.nullable(),
  emergencyContactName: text(120).nullable(),
  emergencyContactPhone: phone.nullable(),
};

export const createStaffSchema = z.object({
  kind: z.enum(STAFF_KINDS),
  name: staffFields.name,
  phone: staffFields.phone,
  email: staffFields.email.optional(),
  siteId: staffFields.siteId.optional(),
  userId: staffFields.userId.optional(),
  licenceNumber: staffFields.licenceNumber.optional(),
  licenceExpiry: staffFields.licenceExpiry.optional(),
  joiningDate: staffFields.joiningDate.optional(),
  emergencyContactName: staffFields.emergencyContactName.optional(),
  emergencyContactPhone: staffFields.emergencyContactPhone.optional(),
});
export type CreateStaffBody = z.infer<typeof createStaffSchema>;

export const updateStaffSchema = z
  .object({
    ...staffFields,
    kind: z.enum(STAFF_KINDS),
    status: z.enum(STAFF_STATUSES),
    photoFileId: z.uuid().nullable(),
  })
  .partial()
  .strict();
export type UpdateStaffBody = z.infer<typeof updateStaffSchema>;

export const replaceCrewSchema = z.object({
  assignments: z
    .array(
      z
        .object({
          staffId: z.uuid(),
          role: z.enum(CREW_ROLES),
          validFrom: date,
          validTo: date.nullable().optional(),
        })
        .refine((a) => !a.validTo || a.validTo >= a.validFrom),
    )
    .max(20),
});
export type ReplaceCrewBody = z.infer<typeof replaceCrewSchema>;
