import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { PositionEntity } from '../../../database/entities/position.entity.js';
import { StudentGuardianEntity } from '../../../database/entities/student-guardian.entity.js';
import { StudentTransportEntity } from '../../../database/entities/student-transport.entity.js';
import { TripStopEventEntity } from '../../../database/entities/trip-stop-event.entity.js';
import { TripEntity } from '../../../database/entities/trip.entity.js';
import { VehicleDailyDistanceEntity } from '../../../database/entities/vehicle-daily-distance.entity.js';
import { VehicleLiveStatusEntity } from '../../../database/entities/vehicle-live-status.entity.js';
import { VehicleStaffEntity } from '../../../database/entities/vehicle-staff.entity.js';
import { VehicleEntity } from '../../../database/entities/vehicle.entity.js';
import type {
  OrgVehicleScope,
  TrackingLiveStatus,
  TrackingLiveTrip,
  TrackingPosition,
  TrackingStaffAssignment,
  TrackingStopEvent,
  TrackingStore,
  TrackingTrip,
  TrackingVehicle,
} from './tracking.store.js';

@Injectable()
export class TypeOrmTrackingStore implements TrackingStore {
  constructor(
    @InjectRepository(VehicleEntity) private readonly vehicles: Repository<VehicleEntity>,
    @InjectRepository(VehicleLiveStatusEntity) private readonly liveStatus: Repository<VehicleLiveStatusEntity>,
    @InjectRepository(PositionEntity) private readonly positions: Repository<PositionEntity>,
    @InjectRepository(VehicleDailyDistanceEntity) private readonly distances: Repository<VehicleDailyDistanceEntity>,
    @InjectRepository(TripEntity) private readonly trips: Repository<TripEntity>,
    @InjectRepository(TripStopEventEntity) private readonly stopEvents: Repository<TripStopEventEntity>,
    @InjectRepository(VehicleStaffEntity) private readonly staff: Repository<VehicleStaffEntity>,
    @InjectRepository(StudentGuardianEntity) private readonly guardians: Repository<StudentGuardianEntity>,
    @InjectRepository(StudentTransportEntity) private readonly transports: Repository<StudentTransportEntity>,
  ) {}

  async findVehiclesInOrg(scope: OrgVehicleScope): Promise<TrackingVehicle[]> {
    const where: Record<string, unknown> = { organizationId: scope.organizationId };
    if (scope.schoolIds) where.schoolId = In(scope.schoolIds);
    const rows = await this.vehicles.find({
      where,
      relations: ['school'],
      order: { registrationNumber: 'ASC' },
    });
    return rows.map((row) => this.toVehicle(row));
  }

  async findVehiclesOnActiveRoutes(routeIds: string[]): Promise<TrackingVehicle[]> {
    if (!routeIds.length) return [];
    const active = await this.trips.find({
      where: { routeId: In(routeIds), status: 'IN_PROGRESS' },
      relations: ['vehicle', 'vehicle.school'],
    });
    return active.map((trip) => trip.vehicle).filter((v): v is VehicleEntity => Boolean(v)).map((v) => this.toVehicle(v));
  }

  async findVehiclesAssignedToUser(userId: string): Promise<TrackingVehicle[]> {
    const assignments = await this.staff.find({
      where: { userId },
      relations: ['vehicle', 'vehicle.school'],
    });
    return assignments.map((row) => row.vehicle).filter(Boolean).map((v) => this.toVehicle(v));
  }

  async findVehicleById(vehicleId: string): Promise<TrackingVehicle | null> {
    const row = await this.vehicles.findOne({ where: { id: vehicleId }, relations: ['school'] });
    return row ? this.toVehicle(row) : null;
  }

  async findLiveStatuses(vehicleIds: string[]): Promise<TrackingLiveStatus[]> {
    if (!vehicleIds.length) return [];
    const rows = await this.liveStatus.find({ where: { vehicleId: In(vehicleIds) } });
    return rows.map((row) => ({
      vehicleId: row.vehicleId,
      imei: row.imei,
      lat: row.lat,
      lng: row.lng,
      speedKmph: row.speedKmph,
      heading: row.heading,
      ignition: row.ignition,
      batteryVoltage: row.batteryVoltage,
      gsmSignal: row.gsmSignal,
      satellites: row.satellites,
      gpsValid: row.gpsValid,
      movementState: row.movementState,
      recordedAt: row.recordedAt,
      updatedAt: row.updatedAt,
      locationSource: row.locationSource,
      accuracyM: row.accuracyM,
    }));
  }

  async findInProgressTripsForVehicles(vehicleIds: string[]): Promise<TrackingLiveTrip[]> {
    if (!vehicleIds.length) return [];
    const rows = await this.trips.find({
      where: { vehicleId: In(vehicleIds), status: 'IN_PROGRESS' },
      relations: ['route', 'driver', 'stopEvents', 'stopEvents.stop'],
    });
    return rows.map((trip) => ({
      id: trip.id,
      vehicleId: trip.vehicleId,
      status: trip.status,
      route: trip.route ? { id: trip.route.id, name: trip.route.name, code: trip.route.code } : null,
      driver: trip.driver ? { id: trip.driver.id, name: trip.driver.name } : null,
      stopEvents: (trip.stopEvents ?? []).map((event) => this.toStopEvent(event)),
    }));
  }

  async findStaffOnVehicles(vehicleIds: string[]): Promise<TrackingStaffAssignment[]> {
    if (!vehicleIds.length) return [];
    const rows = await this.staff.find({ where: { vehicleId: In(vehicleIds) }, relations: ['user'] });
    return rows.map((row) => ({
      vehicleId: row.vehicleId,
      assignmentRole: row.assignmentRole,
      user: row.user ? { id: row.user.id, name: row.user.name } : null,
    }));
  }

  async findTripById(tripId: string): Promise<TrackingTrip | null> {
    const trip = await this.trips.findOne({
      where: { id: tripId },
      relations: ['stopEvents', 'stopEvents.stop'],
    });
    if (!trip) return null;
    return {
      id: trip.id,
      organizationId: trip.organizationId,
      vehicleId: trip.vehicleId,
      routeId: trip.routeId,
      status: trip.status,
      driverId: trip.driverId,
      attendantId: trip.attendantId,
      startedAt: trip.startedAt,
      plannedStart: trip.plannedStart,
      createdAt: trip.createdAt,
      endedAt: trip.endedAt,
      stopEvents: (trip.stopEvents ?? []).map((event) => this.toStopEvent(event)),
    };
  }

  hasInProgressTripOnRoute(routeId: string): Promise<boolean> {
    return this.trips.existsBy({ routeId, status: 'IN_PROGRESS' });
  }

  async findStopEventsForVehicle(vehicleId: string, from: Date, to: Date): Promise<TrackingStopEvent[]> {
    const rows = await this.stopEvents
      .createQueryBuilder('e')
      .innerJoinAndSelect('e.trip', 'trip')
      .leftJoinAndSelect('e.stop', 'stop')
      .where('trip.vehicle_id = :vehicleId', { vehicleId })
      .andWhere('e.scheduled_at BETWEEN :from AND :to', { from, to })
      .orderBy('e.sequence', 'ASC')
      .getMany();
    return rows.map((row) => this.toStopEvent(row));
  }

  async findPositions(vehicleId: string, from: Date, to: Date): Promise<TrackingPosition[]> {
    const rows = await this.positions
      .createQueryBuilder('p')
      .where('p.vehicle_id = :vehicleId', { vehicleId })
      .andWhere('p.recorded_at BETWEEN :from AND :to', { from, to })
      .orderBy('p.recorded_at', 'ASC')
      .getMany();
    return rows.map((row) => ({
      lat: row.lat,
      lng: row.lng,
      recordedAt: row.recordedAt,
      speedKmph: row.speedKmph,
    }));
  }

  async findDailyDistanceM(vehicleId: string, day: string): Promise<number> {
    const row = await this.distances.findOneBy({ vehicleId, day });
    return row?.distanceM ?? 0;
  }

  isStaffAssigned(vehicleId: string, userId: string): Promise<boolean> {
    return this.staff.existsBy({ vehicleId, userId });
  }

  async findGuardianRouteIds(userId: string): Promise<string[]> {
    const links = await this.guardians.find({ where: { userId } });
    if (!links.length) return [];
    const transports = await this.transports.find({
      where: { studentId: In(links.map((link) => link.studentId)) },
    });
    const ids = new Set<string>();
    for (const row of transports) {
      ids.add(row.pickupRouteId);
      ids.add(row.dropRouteId);
    }
    return [...ids];
  }

  private toVehicle(row: VehicleEntity): TrackingVehicle {
    return {
      id: row.id,
      organizationId: row.organizationId,
      schoolId: row.schoolId,
      schoolName: row.school?.name ?? null,
      registrationNumber: row.registrationNumber,
    };
  }

  private toStopEvent(row: TripStopEventEntity): TrackingStopEvent {
    return {
      stopId: row.stopId,
      name: row.stop?.name ?? null,
      status: row.status,
      sequence: row.sequence,
      scheduledAt: row.scheduledAt,
      arrivedAt: row.arrivedAt,
      lat: row.stop?.latitude ?? null,
      lng: row.stop?.longitude ?? null,
    };
  }
}
