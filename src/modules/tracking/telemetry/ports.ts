import type { DeviceAlarm } from "../tracking.model.js";
import type { LbsEvent } from "./events.js";

/**
 * Where stored device alarms go next. Phase 8 (alerts) implements it to raise
 * alerts; until then the worker logs them. Called once per alarm (only when
 * the row was newly stored, never for a redelivery), after the insert; a
 * throw leaves the message pending, and the retry finds the row already
 * stored — so a sink must also pick up unprocessed rows (processed_at IS NULL)
 * on its own schedule rather than rely on this call alone.
 */
export interface DeviceAlarmSink {
  onAlarm(alarm: DeviceAlarm): Promise<void>;
}

export interface ApproximateLocation {
  lat: number;
  lng: number;
  accuracyM: number;
}

/**
 * Cell-tower / Wi-Fi geolocation for gps.lbs.v1 scans. No provider is wired
 * yet (the old code used Unwired Labs with a paid token): the default
 * returns null, so scans only mark the device as heard from. A provider
 * plugs in here; the worker already stores the result as an LBS position and
 * applies it to live state only when no fresher GPS fix exists.
 */
export interface LbsLocator {
  locate(scan: LbsEvent): Promise<ApproximateLocation | null>;
}

export const NO_LBS_LOCATOR: LbsLocator = {
  async locate() {
    return null;
  },
};

/** One live (non-historical) fix as the alert engine sees it. */
export interface ObservedFix {
  recordedAt: Date;
  lat: number;
  lng: number;
  speedKmph: number | null;
}

/** A vehicle's live fixes of one batch, oldest first, with its running trip. */
export interface VehicleFixes {
  orgId: string;
  vehicleId: string;
  siteId: string | null;
  tripId: string | null;
  routeId: string | null;
  fixes: ObservedFix[];
}

/** A gps.status.v1 event applied to an installed device (gateway time). */
export interface ObservedStatus {
  orgId: string;
  vehicleId: string;
  siteId: string | null;
  deviceId: string;
  statusAt: Date;
  online: boolean;
  batteryPercent: number | null;
  externalPower: boolean | null;
}

/**
 * Telemetry the alert engine evaluates (overspeed, low battery, power cut).
 * Called before the batch is acknowledged; a throw leaves the batch pending,
 * so it is delivered again — fixes the worker already applied included
 * (they're stale for live state then). An observer must therefore be
 * idempotent on its own (the alert module keeps a per-vehicle last_fix_at
 * and dedupe keys).
 */
export interface TelemetryObserver {
  onFixes(batch: VehicleFixes[]): Promise<void>;
  onStatus(statuses: ObservedStatus[]): Promise<void>;
}

export const NO_TELEMETRY_OBSERVER: TelemetryObserver = {
  async onFixes() {},
  async onStatus() {},
};
