import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { SchoolEntity } from '../../../database/entities/school.entity.js';
import { TripEntity } from '../../../database/entities/trip.entity.js';
import { UserEntity } from '../../../database/entities/user.entity.js';
import { VehicleLiveStatusEntity } from '../../../database/entities/vehicle-live-status.entity.js';
import { VehicleStaffEntity } from '../../../database/entities/vehicle-staff.entity.js';
import { VehicleEntity } from '../../../database/entities/vehicle.entity.js';
import type {
  FieldLiveStatus,
  FieldStaffRow,
  FieldStore,
  FieldTrip,
} from './field.store.js';

@Injectable()
export class TypeOrmFieldStore implements FieldStore {
  constructor(
    @InjectRepository(TripEntity) private readonly trips: Repository<TripEntity>,
    @InjectRepository(VehicleStaffEntity) private readonly staff: Repository<VehicleStaffEntity>,
    @InjectRepository(SchoolEntity) private readonly schools: Repository<SchoolEntity>,
    @InjectRepository(VehicleLiveStatusEntity) private readonly liveStatus: Repository<VehicleLiveStatusEntity>,
    @InjectRepository(VehicleEntity) private readonly vehicles: Repository<VehicleEntity>,
    @InjectRepository(UserEntity) private readonly users: Repository<UserEntity>,
  ) {}

  async findTripsOnDate(organizationId: string, date: string): Promise<FieldTrip[]> {
    const rows = await this.trips.find({
      where: { organizationId, tripDate: date },
      relations: ['route', 'vehicle'],
      order: { plannedStart: 'ASC' },
    });
    return rows.map((row) => this.toTrip(row, false));
  }

  async findTripById(tripId: string, withStops: boolean): Promise<FieldTrip | null> {
    const row = await this.trips.findOne({
      where: { id: tripId },
      relations: withStops
        ? ['route', 'vehicle', 'driver', 'stopEvents', 'stopEvents.stop']
        : ['route', 'vehicle', 'driver'],
    });
    return row ? this.toTrip(row, withStops) : null;
  }

  async findStaffOnVehicles(vehicleIds: string[]): Promise<FieldStaffRow[]> {
    if (!vehicleIds.length) return [];
    const rows = await this.staff.find({ where: { vehicleId: In(vehicleIds) } });
    return rows.map((row) => ({
      vehicleId: row.vehicleId,
      userId: row.userId,
      assignmentRole: row.assignmentRole,
    }));
  }

  async findLiveStatus(vehicleId: string): Promise<FieldLiveStatus | null> {
    const row = await this.liveStatus.findOneBy({ vehicleId });
    return row
      ? {
          lat: row.lat,
          lng: row.lng,
          speedKmph: row.speedKmph,
          heading: row.heading,
          recordedAt: row.recordedAt,
        }
      : null;
  }

  async findSchoolTimezone(schoolId: string): Promise<string | null> {
    const row = await this.schools.findOneBy({ id: schoolId });
    return row?.timezone ?? null;
  }

  async findVehicleByRegistration(registrationNumber: string): Promise<{ id: string; registrationNumber: string } | null> {
    const row = await this.vehicles.findOneBy({ registrationNumber });
    return row ? { id: row.id, registrationNumber: row.registrationNumber } : null;
  }

  async findUserByEmail(email: string): Promise<{ id: string } | null> {
    const row = await this.users.findOneBy({ email });
    return row ? { id: row.id } : null;
  }

  async findStaffAssignment(vehicleId: string, userId: string): Promise<FieldStaffRow | null> {
    const row = await this.staff.findOneBy({ vehicleId, userId });
    return row
      ? { vehicleId: row.vehicleId, userId: row.userId, assignmentRole: row.assignmentRole }
      : null;
  }

  async createBackupStaff(input: { vehicleId: string; userId: string; validFrom: string }): Promise<void> {
    await this.staff.save(
      this.staff.create({
        vehicleId: input.vehicleId,
        userId: input.userId,
        assignmentRole: 'BACKUP',
        validFrom: input.validFrom,
        validTo: null,
      }),
    );
  }

  async findTripsForVehicleOnDate(
    vehicleId: string,
    date: string,
  ): Promise<{ id: string; driverId: string | null; attendantId: string | null }[]> {
    const rows = await this.trips.find({ where: { vehicleId, tripDate: date } });
    return rows.map((row) => ({ id: row.id, driverId: row.driverId, attendantId: row.attendantId }));
  }

  async assignTripCrew(tripId: string, patch: { driverId?: string; attendantId?: string }): Promise<void> {
    await this.trips.update(tripId, patch);
  }

  private toTrip(row: TripEntity, withStops: boolean): FieldTrip {
    return {
      id: row.id,
      organizationId: row.organizationId,
      schoolId: row.schoolId,
      status: row.status,
      tripDate: row.tripDate,
      plannedStart: row.plannedStart,
      plannedEnd: row.plannedEnd,
      startedAt: row.startedAt,
      endedAt: row.endedAt,
      vehicleId: row.vehicleId,
      driverId: row.driverId,
      attendantId: row.attendantId,
      routeId: row.routeId,
      vehicleRegistration: row.vehicle?.registrationNumber ?? null,
      routeCode: row.route?.code ?? null,
      routeName: row.route?.name ?? null,
      routeDirection: row.route?.direction ?? 'PICKUP',
      stopEvents: withStops
        ? (row.stopEvents ?? []).map((event) => ({
            stopId: event.stopId,
            name: event.stop?.name ?? '',
            sequence: event.sequence,
            scheduledAt: event.scheduledAt,
            status: event.status,
            latitude: event.stop?.latitude ?? null,
            longitude: event.stop?.longitude ?? null,
          }))
        : [],
    };
  }
}
