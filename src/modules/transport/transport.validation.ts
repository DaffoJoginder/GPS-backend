import { z } from "zod";
import {
  DIRECTIONS,
  SHIFTS,
  STOP_RADIUS_MAX_M,
  STOP_RADIUS_MIN_M,
  TIME_PATTERN,
} from "./transport.model.js";

/** Optional free text: trimmed, "" becomes null. */
const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === "" ? null : v));
const name = z.string().trim().min(1).max(120);
const date = z.iso.date();

const stopFields = {
  name,
  landmark: text(200).nullable(),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  radiusMeters: z.number().int().min(STOP_RADIUS_MIN_M).max(STOP_RADIUS_MAX_M),
};

export const createStopSchema = z.object({
  siteId: z.uuid(),
  name: stopFields.name,
  landmark: stopFields.landmark.optional(),
  latitude: stopFields.latitude,
  longitude: stopFields.longitude,
  radiusMeters: stopFields.radiusMeters,
});
export type CreateStopBody = z.infer<typeof createStopSchema>;

/** A stop stays at its site (its routes and riders are that site's). */
export const updateStopSchema = z.object(stopFields).partial().strict();
export type UpdateStopBody = z.infer<typeof updateStopSchema>;

const daysOfWeek = z
  .array(z.number().int().min(0).max(6))
  .min(1)
  .max(7)
  .transform((days) => [...new Set(days)].sort((a, b) => a - b));

const routeFields = {
  name,
  shift: z.enum(SHIFTS),
  direction: z.enum(DIRECTIONS),
  daysOfWeek,
  defaultVehicleId: z.uuid().nullable(),
  active: z.boolean(),
};

export const createRouteSchema = z.object({
  siteId: z.uuid(),
  code: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_-]{1,20}$/)
    .toUpperCase(),
  name: routeFields.name,
  shift: routeFields.shift,
  direction: routeFields.direction,
  daysOfWeek: routeFields.daysOfWeek,
  defaultVehicleId: routeFields.defaultVehicleId.optional(),
  active: routeFields.active.optional(),
});
export type CreateRouteBody = z.infer<typeof createRouteSchema>;

/** Code and site are fixed once created (trips and riders refer to them). */
export const updateRouteSchema = z.object(routeFields).partial().strict();
export type UpdateRouteBody = z.infer<typeof updateRouteSchema>;

/** The array order is the sequence; the service checks count, order and sites. */
export const replaceRouteStopsSchema = z.object({
  stops: z
    .array(
      z.object({
        stopId: z.uuid(),
        scheduledTime: z.string().regex(TIME_PATTERN),
      }),
    )
    .max(100),
});
export type ReplaceRouteStopsBody = z.infer<typeof replaceRouteStopsSchema>;

export const generateTripsSchema = z.object({
  from: date,
  to: date,
  siteId: z.uuid().optional(),
});
export type GenerateTripsBody = z.infer<typeof generateTripsSchema>;

export const cancelTripSchema = z.object({
  reason: text(500).optional(),
});
export type CancelTripBody = z.infer<typeof cancelTripSchema>;

export const reassignTripSchema = z
  .object({
    vehicleId: z.uuid().nullable(),
    driverStaffId: z.uuid().nullable(),
    attendantStaffId: z.uuid().nullable(),
  })
  .partial()
  .strict()
  .refine((body) => Object.keys(body).length > 0);
export type ReassignTripBody = z.infer<typeof reassignTripSchema>;
