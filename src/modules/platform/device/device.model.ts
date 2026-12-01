/** Tracker protocols the GPS gateway decodes (one TCP port each: GT06N 5023, ZHONGXUN 5024, G17 5026). */
export const DEVICE_PROTOCOLS = ["GT06N", "ZHONGXUN", "G17"] as const;
export type DeviceProtocol = (typeof DEVICE_PROTOCOLS)[number];

/** Model recorded when none is given. */
export const DEFAULT_MODEL: Record<DeviceProtocol, string> = {
  GT06N: "GT06N",
  ZHONGXUN: "A50",
  G17: "G17",
};

export const DEVICE_STATUSES = [
  "IN_STOCK",
  "ALLOCATED",
  "INSTALLED",
  "FAULTY",
  "RETIRED",
] as const;
export type DeviceStatus = (typeof DEVICE_STATUSES)[number];

export const IMEI_PATTERN = /^\d{15}$/;

/** Most devices one bulk add or allocation may name. */
export const MAX_BATCH = 500;

export interface Device {
  id: string;
  imei: string;
  sim_number: string | null;
  protocol: DeviceProtocol;
  model: string;
  status: DeviceStatus;
  organization_id: string | null;
  allocated_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

export interface DeviceView {
  id: string;
  imei: string;
  simNumber: string | null;
  protocol: DeviceProtocol;
  model: string;
  status: DeviceStatus;
  organizationId: string | null;
  organizationName: string | null;
  allocatedAt: string | null;
  createdAt: string;
}

export function toDeviceView(
  device: Device,
  organizationName: string | null = null,
): DeviceView {
  return {
    id: device.id,
    imei: device.imei,
    simNumber: device.sim_number,
    protocol: device.protocol,
    model: device.model,
    status: device.status,
    organizationId: device.organization_id,
    organizationName,
    allocatedAt: device.allocated_at?.toISOString() ?? null,
    createdAt: device.created_at.toISOString(),
  };
}

export type NewDevice = Pick<
  Device,
  "imei" | "sim_number" | "protocol" | "model"
>;
