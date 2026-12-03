import { z } from "zod";

// The gateway's wire contract (GPS-ProtocolServer: protocols/normalize.ts,
// publisher/events.ts, protocols/lbs.ts). Parsed leniently — unknown fields
// are ignored — but anything the worker relies on is checked, so a malformed
// event is dead-lettered instead of half-processed.

const isoTime = z.string().refine((value) => !Number.isNaN(Date.parse(value)));
const imei = z.string().regex(/^[0-9]{15}$/);
const nullableNumber = z.number().finite().nullable().optional();

export const positionEventSchema = z.object({
  v: z.literal(1),
  imei,
  protocol: z.string(),
  deviceTime: isoTime,
  serverTime: isoTime,
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  speedKmph: z.number().finite().min(0),
  heading: z.number().finite(),
  altitudeM: nullableNumber,
  satellites: z.number().int().min(0),
  gpsValid: z.boolean(),
  ignition: z.boolean().nullable().optional(),
  batteryVoltage: nullableNumber,
  gsmSignal: nullableNumber,
  isHistorical: z.boolean(),
  // Set when the gateway itself already replaced a too-far-future deviceTime
  // with its own receive time (GPS-ProtocolServer connection-handler.ts). When
  // present, deviceTime is the gateway's correction and reportedDeviceTime is
  // what the device actually sent — the worker must not derive its own
  // time_corrected from deviceTime vs serverTime in this case, since the
  // gateway already made them equal.
  deviceTimeClamped: z.literal(true).optional(),
  reportedDeviceTime: isoTime.optional(),
});
export type PositionEvent = z.infer<typeof positionEventSchema>;

export const statusEventSchema = z.object({
  v: z.literal(1),
  imei,
  protocol: z.string(),
  online: z.boolean(),
  serverTime: isoTime,
  reason: z.string(),
  unknown: z.boolean().optional(),
  ignition: z.boolean().optional(),
  batteryVoltage: z.number().finite().optional(),
  gsmSignal: z.number().finite().optional(),
  batteryPercent: z.number().finite().optional(),
  externalVoltage: z.number().finite().nullable().optional(),
  externalPower: z.boolean().optional(),
  fuelCut: z.boolean().optional(),
  armed: z.boolean().optional(),
  imsi: z.string().optional(),
  iccid: z.string().optional(),
});
export type StatusEvent = z.infer<typeof statusEventSchema>;

export const alarmEventSchema = z.object({
  v: z.literal(1),
  imei,
  protocol: z.string(),
  deviceTime: isoTime,
  serverTime: isoTime,
  alarmCode: z.number().int(),
  alarmName: z.string().optional(),
  lat: z.number().min(-90).max(90).nullable(),
  lng: z.number().min(-180).max(180).nullable(),
});
export type AlarmEvent = z.infer<typeof alarmEventSchema>;

const cell = z.object({
  lac: z.number().int(),
  cid: z.number().int(),
  signal: z.number().nullable(),
});
const wifi = z.object({ bssid: z.string(), signal: z.number().nullable() });

export const lbsEventSchema = z.object({
  v: z.literal(1),
  imei,
  protocol: z.string(),
  deviceTime: isoTime,
  serverTime: isoTime,
  isHistorical: z.boolean(),
  radio: z.enum(["gsm", "lte"]),
  mcc: z.number().int(),
  mnc: z.number().int(),
  cells: z.array(cell),
  wifi: z.array(wifi),
});
export type LbsEvent = z.infer<typeof lbsEventSchema>;

/** JSON text → event, or the reason it can't be one (for the dead-letter stream). */
export function parseEvent<T>(
  schema: z.ZodType<T>,
  data: string | null,
): { ok: true; event: T } | { ok: false; reason: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(data ?? "");
  } catch {
    return { ok: false, reason: "unparseable JSON" };
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return {
      ok: false,
      reason:
        `invalid event: ${issue?.path.join(".") || "(root)"} ${issue?.message ?? ""}`.trim(),
    };
  }
  return { ok: true, event: parsed.data };
}
