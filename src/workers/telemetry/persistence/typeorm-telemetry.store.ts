import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import type { AlertType } from '../../../common/constants/alert.constants.js';
import { AlertRuleEntity } from '../../../database/entities/alert-rule.entity.js';
import { DeviceEntity } from '../../../database/entities/device.entity.js';
import { TripStopEventEntity } from '../../../database/entities/trip-stop-event.entity.js';
import { TripEntity } from '../../../database/entities/trip.entity.js';
import { VehicleDailyDistanceEntity } from '../../../database/entities/vehicle-daily-distance.entity.js';
import { VehicleDeviceEntity } from '../../../database/entities/vehicle-device.entity.js';
import { VehicleLiveStatusEntity } from '../../../database/entities/vehicle-live-status.entity.js';
import { VehicleEntity } from '../../../database/entities/vehicle.entity.js';
import type { MovementState } from '../pipeline/movement-state.util.js';
import type {
  TelemetryAlertRule,
  TelemetryDevice,
  TelemetryInstall,
  TelemetryLiveStatus,
  TelemetryLiveUpsert,
  TelemetryPositionInsert,
  TelemetryStopEvent,
  TelemetryStore,
  TelemetryTrip,
  TelemetryVehicle,
} from './telemetry.store.js';

@Injectable()
export class TypeOrmTelemetryStore implements TelemetryStore {
  constructor(
    @InjectRepository(DeviceEntity) private readonly devices: Repository<DeviceEntity>,
    @InjectRepository(VehicleEntity) private readonly vehicles: Repository<VehicleEntity>,
    @InjectRepository(VehicleDeviceEntity) private readonly installs: Repository<VehicleDeviceEntity>,
    @InjectRepository(VehicleLiveStatusEntity) private readonly live: Repository<VehicleLiveStatusEntity>,
    @InjectRepository(VehicleDailyDistanceEntity) private readonly distances: Repository<VehicleDailyDistanceEntity>,
    @InjectRepository(TripEntity) private readonly trips: Repository<TripEntity>,
    @InjectRepository(TripStopEventEntity) private readonly stopEvents: Repository<TripStopEventEntity>,
    @InjectRepository(AlertRuleEntity) private readonly rules: Repository<AlertRuleEntity>,
  ) {}

  async findDeviceByImei(imei: string): Promise<TelemetryDevice | null> {
    const row = await this.devices.findOneBy({ imei });
    return row ? { id: row.id, imei: row.imei, status: row.status } : null;
  }

  async findVehicleByRegistration(registrationNumber: string): Promise<{ id: string } | null> {
    const row = await this.vehicles.findOneBy({ registrationNumber });
    return row ? { id: row.id } : null;
  }

  async findVehicleById(vehicleId: string): Promise<TelemetryVehicle | null> {
    const row = await this.vehicles.findOneBy({ id: vehicleId });
    return row
      ? {
          id: row.id,
          organizationId: row.organizationId,
          schoolId: row.schoolId,
          registrationNumber: row.registrationNumber,
          overspeedLimitKmh: row.overspeedLimitKmh,
        }
      : null;
  }

  async findActiveInstallByDevice(deviceId: string): Promise<TelemetryInstall | null> {
    const row = await this.installs.findOne({ where: { deviceId, removedAt: IsNull() } });
    return row ? { vehicleId: row.vehicleId } : null;
  }

  async createInstall(vehicleId: string, deviceId: string): Promise<void> {
    await this.installs.save(
      this.installs.create({ vehicleId, deviceId, installedAt: new Date(), removedAt: null }),
    );
  }

  async markDeviceInstalled(deviceId: string): Promise<void> {
    await this.devices.update(deviceId, { status: 'INSTALLED' });
  }

  async findLiveStatus(vehicleId: string): Promise<TelemetryLiveStatus | null> {
    const row = await this.live.findOneBy({ vehicleId });
    return row ? this.toLive(row) : null;
  }

  async incrementDailyDistance(vehicleId: string, day: string, meters: number): Promise<void> {
    await this.distances.query(
      `INSERT INTO vehicle_daily_distance (vehicle_id, day, distance_m)
       VALUES ($1, $2, $3)
       ON CONFLICT (vehicle_id, day) DO UPDATE SET distance_m = vehicle_daily_distance.distance_m + EXCLUDED.distance_m`,
      [vehicleId, day, meters],
    );
  }

  async upsertLiveStatus(input: TelemetryLiveUpsert): Promise<void> {
    const row = this.live.create({
      vehicleId: input.vehicleId,
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      deviceId: input.deviceId,
      imei: input.imei,
      lat: input.lat,
      lng: input.lng,
      speedKmph: input.speedKmph,
      heading: input.heading,
      ignition: input.ignition,
      batteryVoltage: input.batteryVoltage,
      gsmSignal: input.gsmSignal,
      satellites: input.satellites,
      gpsValid: input.gpsValid,
      movementState: input.movementState as MovementState,
      recordedAt: input.recordedAt,
      tripId: input.tripId,
      routeId: input.routeId,
      locationSource: input.locationSource ?? 'GPS',
      accuracyM: input.accuracyM ?? null,
    });
    await this.live.save(row);
  }

  async insertPositions(batch: TelemetryPositionInsert[]): Promise<void> {
    if (!batch.length) return;
    const values: unknown[] = [];
    const placeholders = batch.map((row, i) => {
      const o = i * 18;
      values.push(
        row.id,
        row.organizationId,
        row.vehicleId,
        row.deviceId,
        row.recordedAt,
        row.lat,
        row.lng,
        row.speedKmph,
        row.heading,
        row.satellites,
        row.gpsValid,
        row.ignition,
        row.batteryVoltage,
        row.gsmSignal,
        row.isHistorical,
        row.movementState,
        row.source ?? 'GPS',
        row.accuracyM ?? null,
      );
      return `($${o + 1},$${o + 2},$${o + 3},$${o + 4},$${o + 5},now(),$${o + 6},$${o + 7},$${o + 8},$${o + 9},$${o + 10},$${o + 11},$${o + 12},$${o + 13},$${o + 14},$${o + 15},$${o + 16},$${o + 17},$${o + 18})`;
    });
    await this.live.manager.query(
      `INSERT INTO positions (
         id, organization_id, vehicle_id, device_id, recorded_at, received_at,
         lat, lng, speed_kmph, heading, satellites, gps_valid, ignition,
         battery_voltage, gsm_signal, is_historical, movement_state, source, accuracy_m
       ) VALUES ${placeholders.join(',')}
       ON CONFLICT (device_id, recorded_at) DO NOTHING`,
      values,
    );
  }

  async findStaleLiveStatuses(cutoff: Date): Promise<TelemetryLiveStatus[]> {
    const rows = await this.live
      .createQueryBuilder('live')
      .where("live.movement_state <> 'OFFLINE'")
      .andWhere('live.recorded_at < :cut', { cut: cutoff })
      .getMany();
    return rows.map((row) => this.toLive(row));
  }

  async markLiveOffline(vehicleId: string): Promise<void> {
    await this.live.update({ vehicleId }, { movementState: 'OFFLINE' });
  }

  async findInProgressTripForVehicle(vehicleId: string): Promise<TelemetryTrip | null> {
    const trip = await this.trips.findOne({
      where: { vehicleId, status: 'IN_PROGRESS' },
      relations: ['stopEvents', 'stopEvents.stop', 'route'],
      order: { startedAt: 'DESC', createdAt: 'DESC' },
    });
    if (!trip) return null;
    return {
      id: trip.id,
      organizationId: trip.organizationId,
      vehicleId: trip.vehicleId,
      routeId: trip.routeId,
      routeName: trip.route?.name ?? null,
      routeDirection: trip.route?.direction ?? null,
      stopEvents: (trip.stopEvents ?? []).map((row) => ({
        id: row.id,
        stopId: row.stopId,
        sequence: row.sequence,
        status: row.status,
        latitude: row.stop?.latitude ?? 0,
        longitude: row.stop?.longitude ?? 0,
        radiusMeters: row.stop?.radiusMeters ?? 80,
        dwellStartedAt: row.dwellStartedAt,
        arrivedAt: row.arrivedAt,
        departedAt: row.departedAt,
        delaySeconds: row.delaySeconds,
        scheduledAt: row.scheduledAt,
        stopName: row.stop?.name ?? null,
      })),
    };
  }

  async saveStopEvents(events: TelemetryStopEvent[]): Promise<void> {
    if (!events.length) return;
    for (const event of events) {
      await this.stopEvents.update(event.id, {
        status: event.status as TripStopEventEntity['status'],
        dwellStartedAt: event.dwellStartedAt,
        arrivedAt: event.arrivedAt,
        departedAt: event.departedAt,
        delaySeconds: event.delaySeconds,
      });
    }
  }

  async findEnabledRules(organizationId: string, type: AlertType): Promise<TelemetryAlertRule[]> {
    const rows = await this.rules.find({
      where: { organizationId, type, enabled: true },
    });
    return rows.map((row) => ({
      schoolId: row.schoolId,
      thresholdValue: row.thresholdValue,
      thresholdDurationSeconds: row.thresholdDurationSeconds,
    }));
  }

  async findAllLiveStatuses(): Promise<TelemetryLiveStatus[]> {
    const rows = await this.live.find();
    return rows.map((row) => this.toLive(row));
  }

  private toLive(row: VehicleLiveStatusEntity): TelemetryLiveStatus {
    return {
      vehicleId: row.vehicleId,
      organizationId: row.organizationId,
      schoolId: row.schoolId,
      lat: row.lat,
      lng: row.lng,
      recordedAt: row.recordedAt,
      satellites: row.satellites,
      gpsValid: row.gpsValid,
      movementState: row.movementState,
      tripId: row.tripId,
      locationSource: row.locationSource,
      accuracyM: row.accuracyM,
      ignition: row.ignition,
      batteryVoltage: row.batteryVoltage,
      gsmSignal: row.gsmSignal,
      routeId: row.routeId,
    };
  }
}
