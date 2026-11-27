import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Repository } from 'typeorm';
import { AlertEntity } from '../../../database/entities/alert.entity.js';
import { SchoolEntity } from '../../../database/entities/school.entity.js';
import { StudentTransportEntity } from '../../../database/entities/student-transport.entity.js';
import { TripStopEventEntity } from '../../../database/entities/trip-stop-event.entity.js';
import { TripEntity } from '../../../database/entities/trip.entity.js';
import { VehicleDeviceEntity } from '../../../database/entities/vehicle-device.entity.js';
import { VehicleLiveStatusEntity } from '../../../database/entities/vehicle-live-status.entity.js';
import { VehicleEntity } from '../../../database/entities/vehicle.entity.js';
import type {
  DashboardAlert,
  DashboardArrival,
  DashboardInstall,
  DashboardLiveStatus,
  DashboardStore,
  DashboardTrip,
  DashboardVehicle,
} from './dashboard.store.js';

@Injectable()
export class TypeOrmDashboardStore implements DashboardStore {
  constructor(
    @InjectRepository(SchoolEntity) private readonly schools: Repository<SchoolEntity>,
    @InjectRepository(VehicleEntity) private readonly vehicles: Repository<VehicleEntity>,
    @InjectRepository(VehicleLiveStatusEntity) private readonly live: Repository<VehicleLiveStatusEntity>,
    @InjectRepository(VehicleDeviceEntity) private readonly installs: Repository<VehicleDeviceEntity>,
    @InjectRepository(TripEntity) private readonly trips: Repository<TripEntity>,
    @InjectRepository(TripStopEventEntity) private readonly stopEvents: Repository<TripStopEventEntity>,
    @InjectRepository(AlertEntity) private readonly alerts: Repository<AlertEntity>,
    @InjectRepository(StudentTransportEntity) private readonly assignments: Repository<StudentTransportEntity>,
  ) {}

  async findSchoolTimezone(schoolId: string): Promise<string | null> {
    const row = await this.schools.findOneBy({ id: schoolId });
    return row?.timezone ?? null;
  }

  async findVehiclesInScope(orgId: string, schoolIds: string[] | null): Promise<DashboardVehicle[]> {
    const rows = await this.vehicles.find({
      where: schoolIds ? { organizationId: orgId, schoolId: In(schoolIds) } : { organizationId: orgId },
    });
    return rows.map((row) => ({ id: row.id }));
  }

  async findLiveStatuses(vehicleIds: string[]): Promise<DashboardLiveStatus[]> {
    if (!vehicleIds.length) return [];
    const rows = await this.live.find({ where: { vehicleId: In(vehicleIds) } });
    return rows.map((row) => ({
      vehicleId: row.vehicleId,
      movementState: row.movementState,
      recordedAt: row.recordedAt,
    }));
  }

  async findTripsOnDate(
    orgId: string,
    schoolIds: string[] | null,
    date: string,
    status?: string,
  ): Promise<DashboardTrip[]> {
    const where = schoolIds
      ? { organizationId: orgId, tripDate: date, schoolId: In(schoolIds), ...(status ? { status: status as TripEntity['status'] } : {}) }
      : { organizationId: orgId, tripDate: date, ...(status ? { status: status as TripEntity['status'] } : {}) };
    const rows = await this.trips.find({ where });
    return rows.map((row) => ({ vehicleId: row.vehicleId, status: row.status, routeId: row.routeId }));
  }

  async countAlertsInRange(orgId: string, schoolIds: string[] | null, start: Date, end: Date): Promise<number> {
    const qb = this.alerts
      .createQueryBuilder('alert')
      .where('alert.organizationId = :orgId', { orgId })
      .andWhere('alert.createdAt >= :start AND alert.createdAt < :end', { start, end });
    if (schoolIds) qb.andWhere('alert.schoolId IN (:...schoolIds)', { schoolIds });
    return qb.getCount();
  }

  async countTripsOnDate(orgId: string, schoolIds: string[] | null, date: string): Promise<number> {
    const qb = this.trips
      .createQueryBuilder('trip')
      .where('trip.organizationId = :orgId', { orgId })
      .andWhere('trip.tripDate = :date', { date });
    if (schoolIds) qb.andWhere('trip.schoolId IN (:...schoolIds)', { schoolIds });
    return qb.getCount();
  }

  async findArrivalsOnDate(orgId: string, schoolIds: string[] | null, date: string): Promise<DashboardArrival[]> {
    const qb = this.stopEvents
      .createQueryBuilder('event')
      .innerJoin(TripEntity, 'trip', 'trip.id = event.tripId')
      .where('trip.organizationId = :orgId', { orgId })
      .andWhere('trip.tripDate = :date', { date })
      .andWhere('event.arrivedAt IS NOT NULL');
    if (schoolIds) qb.andWhere('trip.schoolId IN (:...schoolIds)', { schoolIds });
    return qb.select(['event.delaySeconds AS "delaySeconds"']).getRawMany<{ delaySeconds: number | null }>();
  }

  async findAlertsInRange(orgId: string, schoolIds: string[] | null, start: Date, end: Date): Promise<DashboardAlert[]> {
    const qb = this.alerts
      .createQueryBuilder('alert')
      .where('alert.organizationId = :orgId', { orgId })
      .andWhere('alert.createdAt >= :start AND alert.createdAt < :end', { start, end });
    if (schoolIds) qb.andWhere('alert.schoolId IN (:...schoolIds)', { schoolIds });
    const rows = await qb.getMany();
    return rows.map((row) => ({
      id: row.id,
      type: row.type,
      severity: row.severity,
      status: row.status,
      vehicleId: row.vehicleId,
      createdAt: row.createdAt,
    }));
  }

  async findActiveInstalls(vehicleIds: string[]): Promise<DashboardInstall[]> {
    if (!vehicleIds.length) return [];
    const rows = await this.installs.find({
      where: { vehicleId: In(vehicleIds), removedAt: IsNull() },
      relations: ['device'],
    });
    return rows.map((row) => ({ vehicleId: row.vehicleId }));
  }

  async findAssignedStudentCountOnRoutes(routeIds: string[]): Promise<number> {
    if (!routeIds.length) return 0;
    const assigned = await this.assignments.find({
      where: [
        { pickupRouteId: In(routeIds), validTo: IsNull() },
        { dropRouteId: In(routeIds), validTo: IsNull() },
      ],
    });
    return new Set(assigned.map((row) => row.studentId)).size;
  }
}
