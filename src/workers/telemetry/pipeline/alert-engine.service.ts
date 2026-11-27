import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import {
  DEFAULT_OVERSPEED_LIMIT_KMPH,
  OVERSPEED_MIN_DURATION_SECONDS,
} from '../../../common/constants/alert.constants.js';
import { AlertsService } from '../../../modules/alerts/services/alerts.service.js';
import {
  INITIAL_OVERSPEED_STATE,
  trackOverspeed,
  type OverspeedState,
} from '../../../modules/alerts/utils/overspeed.util.js';
import { mapDeviceAlarm } from '../../../modules/alerts/utils/device-alarm.util.js';
import { resolveRule } from '../../../modules/alerts/utils/rule-resolution.util.js';
import { TELEMETRY_STORE, type TelemetryStore, type TelemetryVehicle } from '../persistence/telemetry.store.js';

/** ALR-01 — real-time rule evaluation on each live fix / device alarm. */
@Injectable()
export class AlertEngineService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AlertEngineService.name);
  private readonly overspeed = new Map<string, OverspeedState>();
  private sweep: NodeJS.Timeout | null = null;

  constructor(
    private readonly alerts: AlertsService,
    @Inject(TELEMETRY_STORE) private readonly store: TelemetryStore,
  ) {}

  onModuleInit() {
    this.sweep = setInterval(() => {
      this.sweepOffline().catch((err) => this.logger.warn(err.message));
    }, 30_000);
  }

  onModuleDestroy() {
    if (this.sweep) clearInterval(this.sweep);
  }

  async observeFix(input: {
    organizationId: string;
    schoolId: string | null;
    vehicleId: string;
    tripId: string | null;
    lat: number;
    lng: number;
    speedKmph: number;
    batteryVoltage: number | null;
    at: Date;
  }) {
    const vehicle = await this.store.findVehicleById(input.vehicleId);
    if (!vehicle) return;

    await this.evalOverspeed(vehicle, input);
    await this.evalLowBattery(vehicle, input);
  }

  async observeAlarm(input: {
    organizationId: string;
    schoolId: string | null;
    vehicleId: string;
    tripId: string | null;
    lat: number | null;
    lng: number | null;
    alarmCode: number;
    /** Gateway protocol (GT06N, G17, …): alarm codes mean different things per protocol. */
    protocol?: string | null;
    /** Gateway's name for the code (e.g. "displacement"), kept on the alert so the UI can show the cause. */
    alarmName?: string | null;
  }) {
    const type = mapDeviceAlarm(input.protocol, input.alarmCode);
    if (!type) return;
    await this.alerts.raise({
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      vehicleId: input.vehicleId,
      tripId: input.tripId,
      type,
      lat: input.lat,
      lng: input.lng,
      data: {
        alarmCode: input.alarmCode,
        ...(input.alarmName ? { alarmName: input.alarmName } : {}),
        ...(input.protocol ? { protocol: input.protocol } : {}),
        source: 'device',
      },
    });
  }

  private async evalOverspeed(
    vehicle: TelemetryVehicle,
    input: { organizationId: string; schoolId: string | null; vehicleId: string; tripId: string | null; lat: number; lng: number; speedKmph: number; at: Date },
  ) {
    const rules = await this.store.findEnabledRules(input.organizationId, 'OVERSPEED');
    const rule = input.schoolId ? resolveRule(input.schoolId, rules) : rules.find((r) => r.schoolId === null);
    const limit = vehicle.overspeedLimitKmh ?? rule?.thresholdValue ?? DEFAULT_OVERSPEED_LIMIT_KMPH;
    const minDuration = rule?.thresholdDurationSeconds ?? OVERSPEED_MIN_DURATION_SECONDS;
    const prev = this.overspeed.get(input.vehicleId) ?? INITIAL_OVERSPEED_STATE;
    const result = trackOverspeed(prev, input.speedKmph, limit, input.at, minDuration);
    this.overspeed.set(input.vehicleId, result.state);
    if (!result.shouldTrigger) return;

    await this.alerts.raise({
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      vehicleId: input.vehicleId,
      tripId: input.tripId,
      type: 'OVERSPEED',
      lat: input.lat,
      lng: input.lng,
      data: {
        peakSpeedKmph: result.state.peakSpeedKmph,
        durationSeconds: Math.round(result.durationSeconds),
        limitKmph: limit,
        lat: input.lat,
        lng: input.lng,
      },
    });
  }

  private async evalLowBattery(
    vehicle: TelemetryVehicle,
    input: { organizationId: string; schoolId: string | null; vehicleId: string; tripId: string | null; lat: number; lng: number; batteryVoltage: number | null },
  ) {
    if (input.batteryVoltage == null) return;
    const rules = await this.store.findEnabledRules(input.organizationId, 'LOW_BATTERY');
    const rule = input.schoolId ? resolveRule(input.schoolId, rules) : rules.find((r) => r.schoolId === null);
    const threshold = (rule?.thresholdValue ?? 37) / 10;
    if (input.batteryVoltage >= threshold) return;
    await this.alerts.raise({
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      vehicleId: vehicle.id,
      tripId: input.tripId,
      type: 'LOW_BATTERY',
      lat: input.lat,
      lng: input.lng,
      data: { batteryVoltage: input.batteryVoltage, threshold },
    });
  }

  private async sweepOffline() {
    const rows = await this.store.findAllLiveStatuses();
    const now = Date.now();
    for (const row of rows) {
      if (!row.recordedAt) continue;
      const ageSec = (now - row.recordedAt.getTime()) / 1000;
      const trip = await this.store.findInProgressTripForVehicle(row.vehicleId);
      const onTrip = Boolean(trip);
      const limit = onTrip ? 10 * 60 : 30 * 60;
      if (ageSec < limit) continue;
      await this.alerts.raise({
        organizationId: row.organizationId,
        schoolId: row.schoolId,
        vehicleId: row.vehicleId,
        tripId: trip?.id ?? row.tripId,
        type: 'DEVICE_OFFLINE',
        lat: row.lat,
        lng: row.lng,
        data: { silentSeconds: Math.round(ageSec), duringTrip: onTrip },
      });
    }
  }
}
