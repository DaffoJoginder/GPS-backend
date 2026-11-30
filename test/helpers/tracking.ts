import type { Knex } from "knex";
import { seedDevice, seedVehicle } from "./fixtures.js";

/** An allocated device installed on a new vehicle of the organisation. */
export async function seedTrackedVehicle(
  db: Knex,
  orgId: string,
  imei: string,
  fields: { registration?: string; siteId?: string | null } = {},
): Promise<{ vehicleId: string; deviceId: string }> {
  const vehicleId = await seedVehicle(
    db,
    orgId,
    fields.registration ?? `KA01${imei.slice(-4)}`,
    { site_id: fields.siteId ?? null },
  );
  const deviceId = await seedDevice(db, imei, {
    status: "INSTALLED",
    organization_id: orgId,
    allocated_at: new Date(),
  });
  await db("vehicle_devices").insert({
    organization_id: orgId,
    vehicle_id: vehicleId,
    device_id: deviceId,
  });
  return { vehicleId, deviceId };
}

/** A gps.position.v1 event as the gateway writes it. */
export function positionEvent(
  imei: string,
  at: Date,
  fields: Partial<Record<string, unknown>> = {},
): Record<string, unknown> {
  return {
    v: 1,
    imei,
    protocol: "GT06N",
    deviceTime: at.toISOString(),
    serverTime: at.toISOString(),
    lat: 28.6139,
    lng: 77.209,
    speedKmph: 30,
    heading: 90,
    altitudeM: null,
    satellites: 9,
    gpsValid: true,
    ignition: true,
    batteryVoltage: 4.1,
    gsmSignal: 4,
    isHistorical: false,
    raw: { packetType: "0x12", hex: "" },
    ...fields,
  };
}
