import { z } from "zod";
import { DEVICE_PROTOCOLS, IMEI_PATTERN, MAX_BATCH } from "./device.model.js";

const simNumber = z.string().trim().min(1).max(32);
const model = z.string().trim().min(1).max(60);

export const createDeviceSchema = z.object({
  imei: z.string().trim().regex(IMEI_PATTERN),
  protocol: z.enum(DEVICE_PROTOCOLS),
  model: model.optional(),
  simNumber: simNumber.optional(),
});
export type CreateDeviceBody = z.infer<typeof createDeviceSchema>;

/**
 * Rows are checked one by one in the service (bad IMEI, unknown protocol,
 * duplicates), so one bad row is reported without rejecting the batch.
 */
export const bulkDevicesSchema = z.object({
  devices: z
    .array(
      z.object({
        imei: z.string().trim().max(32),
        protocol: z.string().trim().toUpperCase().max(16),
        model: model.optional(),
        simNumber: simNumber.optional(),
      }),
    )
    .min(1)
    .max(MAX_BATCH),
});
export type BulkDevicesBody = z.infer<typeof bulkDevicesSchema>;

export const allocateDevicesSchema = z.object({
  organizationId: z.uuid(),
  deviceIds: z
    .array(z.uuid())
    .min(1)
    .max(MAX_BATCH)
    .transform((ids) => [...new Set(ids)]),
});
export type AllocateDevicesBody = z.infer<typeof allocateDevicesSchema>;
