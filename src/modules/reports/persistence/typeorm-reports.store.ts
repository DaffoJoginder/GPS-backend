import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { AlertEntity } from '../../../database/entities/alert.entity.js';
import { ReportExportJobEntity } from '../../../database/entities/report-export-job.entity.js';
import { SchoolEntity } from '../../../database/entities/school.entity.js';
import { TripEntity } from '../../../database/entities/trip.entity.js';
import { VehicleDailyDistanceEntity } from '../../../database/entities/vehicle-daily-distance.entity.js';
import { VehicleStaffEntity } from '../../../database/entities/vehicle-staff.entity.js';
import type {
  ReportsAlertRow,
  ReportsDistanceRow,
  ReportsDriver,
  ReportsExportCreate,
  ReportsExportJob,
  ReportsOverspeedAlert,
  ReportsScope,
  ReportsStore,
  ReportsTripRow,
} from './reports.store.js';

@Injectable()
export class TypeOrmReportsStore implements ReportsStore {
  constructor(
    @InjectRepository(SchoolEntity) private readonly schools: Repository<SchoolEntity>,
    @InjectRepository(TripEntity) private readonly trips: Repository<TripEntity>,
    @InjectRepository(AlertEntity) private readonly alerts: Repository<AlertEntity>,
    @InjectRepository(VehicleDailyDistanceEntity) private readonly distances: Repository<VehicleDailyDistanceEntity>,
    @InjectRepository(VehicleStaffEntity) private readonly staff: Repository<VehicleStaffEntity>,
    @InjectRepository(ReportExportJobEntity) private readonly jobs: Repository<ReportExportJobEntity>,
  ) {}

  async findSchoolTimezone(schoolId: string): Promise<string | null> {
    const row = await this.schools.findOneBy({ id: schoolId });
    return row?.timezone ?? null;
  }

  async findTripsForSummary(scope: ReportsScope): Promise<ReportsTripRow[]> {
    const qb = this.trips
      .createQueryBuilder('trip')
      .leftJoinAndSelect('trip.route', 'route')
      .leftJoinAndSelect('trip.vehicle', 'vehicle')
      .leftJoinAndSelect('trip.driver', 'driver')
      .where('trip.organizationId = :orgId', { orgId: scope.orgId })
      .andWhere('trip.tripDate BETWEEN :from AND :to', { from: scope.from, to: scope.to })
      .orderBy('trip.plannedStart', 'ASC');
    if (scope.schoolIds) qb.andWhere('trip.schoolId IN (:...schoolIds)', { schoolIds: scope.schoolIds });
    if (scope.routeId) qb.andWhere('trip.routeId = :routeId', { routeId: scope.routeId });
    if (scope.vehicleId) qb.andWhere('trip.vehicleId = :vehicleId', { vehicleId: scope.vehicleId });
    const rows = await qb.getMany();
    return rows.map((trip) => ({
      id: trip.id,
      tripDate: trip.tripDate,
      routeCode: trip.route?.code ?? '',
      routeName: trip.route?.name ?? '',
      vehicleRegistration: trip.vehicle?.registrationNumber ?? '',
      vehicleId: trip.vehicleId,
      plannedStart: trip.plannedStart,
      startedAt: trip.startedAt,
      plannedEnd: trip.plannedEnd,
      endedAt: trip.endedAt,
      status: trip.status,
    }));
  }

  async findOverspeedAlertsForTrips(orgId: string, tripIds: string[]): Promise<ReportsOverspeedAlert[]> {
    const rows = await this.alerts.find({
      where: {
        organizationId: orgId,
        type: 'OVERSPEED',
        ...(tripIds.length ? { tripId: In(tripIds) } : {}),
      },
    });
    return rows.map((row) => this.toOverspeed(row));
  }

  async findDistancesByVehicles(vehicleIds: string[]): Promise<Map<string, number>> {
    const map = new Map<string, number>();
    if (!vehicleIds.length) return map;
    const rows = await this.distances.find({ where: { vehicleId: In(vehicleIds) } });
    for (const row of rows) map.set(`${row.vehicleId}:${row.day}`, row.distanceM);
    return map;
  }

  async findOverspeedAlertsInRange(scope: ReportsScope): Promise<ReportsOverspeedAlert[]> {
    const qb = this.alerts
      .createQueryBuilder('alert')
      .leftJoinAndSelect('alert.vehicle', 'vehicle')
      .where('alert.organizationId = :orgId', { orgId: scope.orgId })
      .andWhere('alert.type = :type', { type: 'OVERSPEED' })
      .andWhere('alert.createdAt >= :start AND alert.createdAt < :end', { start: scope.start, end: scope.end })
      .orderBy('alert.createdAt', 'DESC');
    if (scope.schoolIds) qb.andWhere('alert.schoolId IN (:...schoolIds)', { schoolIds: scope.schoolIds });
    if (scope.vehicleId) qb.andWhere('alert.vehicleId = :vehicleId', { vehicleId: scope.vehicleId });
    const rows = await qb.getMany();
    return rows.map((row) => this.toOverspeed(row));
  }

  async findPrimaryDrivers(vehicleIds: string[]): Promise<ReportsDriver[]> {
    if (!vehicleIds.length) return [];
    const rows = await this.staff.find({
      where: { vehicleId: In(vehicleIds), assignmentRole: 'PRIMARY' },
      relations: ['user'],
    });
    return rows.map((row) => ({
      vehicleId: row.vehicleId,
      userId: row.user?.id ?? '',
      name: row.user?.name ?? '',
    }));
  }

  async findDailyDistances(scope: ReportsScope): Promise<ReportsDistanceRow[]> {
    const qb = this.distances
      .createQueryBuilder('dist')
      .innerJoinAndSelect('dist.vehicle', 'vehicle')
      .where('vehicle.organizationId = :orgId', { orgId: scope.orgId })
      .andWhere('dist.day BETWEEN :from AND :to', { from: scope.from, to: scope.to })
      .orderBy('dist.day', 'ASC')
      .addOrderBy('vehicle.registrationNumber', 'ASC');
    if (scope.schoolIds) qb.andWhere('vehicle.schoolId IN (:...schoolIds)', { schoolIds: scope.schoolIds });
    if (scope.vehicleId) qb.andWhere('dist.vehicleId = :vehicleId', { vehicleId: scope.vehicleId });
    const rows = await qb.getMany();
    return rows.map((row) => ({
      day: row.day,
      vehicleId: row.vehicleId,
      vehicleRegistration: row.vehicle?.registrationNumber ?? '',
      distanceM: row.distanceM,
    }));
  }

  async findAlertsForSummary(scope: ReportsScope): Promise<ReportsAlertRow[]> {
    const qb = this.alerts
      .createQueryBuilder('alert')
      .leftJoinAndSelect('alert.vehicle', 'vehicle')
      .where('alert.organizationId = :orgId', { orgId: scope.orgId })
      .andWhere('alert.createdAt >= :start AND alert.createdAt < :end', { start: scope.start, end: scope.end })
      .orderBy('alert.createdAt', 'DESC');
    if (scope.schoolIds) qb.andWhere('alert.schoolId IN (:...schoolIds)', { schoolIds: scope.schoolIds });
    if (scope.type) qb.andWhere('alert.type = :type', { type: scope.type });
    if (scope.status) qb.andWhere('alert.status = :status', { status: scope.status });
    const rows = await qb.getMany();
    return rows.map((row) => ({
      id: row.id,
      createdAt: row.createdAt,
      type: row.type,
      severity: row.severity,
      status: row.status,
      vehicleRegistration: row.vehicle?.registrationNumber ?? '',
    }));
  }

  async createExportJob(input: ReportsExportCreate): Promise<ReportsExportJob> {
    const row = await this.jobs.save(
      this.jobs.create({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        userId: input.userId,
        reportCode: input.reportCode,
        format: input.format,
        filters: input.filters,
        status: 'PENDING',
      }),
    );
    return this.toJob(row);
  }

  async listExportJobs(organizationId: string, userId: string): Promise<ReportsExportJob[]> {
    const rows = await this.jobs.find({
      where: { organizationId, userId },
      order: { createdAt: 'DESC' },
      take: 50,
    });
    return rows.map((row) => this.toJob(row));
  }

  async findExportJobInOrg(id: string, organizationId: string): Promise<ReportsExportJob | null> {
    const row = await this.jobs.findOneBy({ id, organizationId });
    return row ? this.toJob(row) : null;
  }

  async findExportJobById(id: string): Promise<ReportsExportJob | null> {
    const row = await this.jobs.findOneBy({ id });
    return row ? this.toJob(row) : null;
  }

  async markExportRunning(id: string): Promise<void> {
    await this.jobs.update(id, { status: 'RUNNING' });
  }

  async completeExportJob(
    id: string,
    input: { totalRows: number; filePath: string; downloadToken: string; downloadExpiresAt: Date; completedAt: Date },
  ): Promise<void> {
    await this.jobs.update(id, {
      status: 'COMPLETED',
      totalRows: input.totalRows,
      filePath: input.filePath,
      downloadToken: input.downloadToken,
      downloadExpiresAt: input.downloadExpiresAt,
      completedAt: input.completedAt,
      error: null,
    });
  }

  async failExportJob(id: string, error: string, completedAt: Date): Promise<void> {
    await this.jobs.update(id, { status: 'FAILED', error, completedAt });
  }

  private toOverspeed(row: AlertEntity): ReportsOverspeedAlert {
    return {
      id: row.id,
      tripId: row.tripId,
      vehicleId: row.vehicleId,
      vehicleRegistration: row.vehicle?.registrationNumber ?? '',
      createdAt: row.createdAt,
      lat: row.lat,
      lng: row.lng,
      status: row.status,
      peakSpeedKmph: Number(row.data?.peakSpeedKmph ?? 0),
      durationSeconds: Number(row.data?.durationSeconds ?? 0),
    };
  }

  private toJob(row: ReportExportJobEntity): ReportsExportJob {
    return {
      id: row.id,
      organizationId: row.organizationId,
      schoolId: row.schoolId,
      userId: row.userId,
      reportCode: row.reportCode,
      format: row.format,
      filters: row.filters,
      status: row.status,
      totalRows: row.totalRows,
      filePath: row.filePath,
      downloadToken: row.downloadToken,
      downloadExpiresAt: row.downloadExpiresAt,
      error: row.error,
      createdAt: row.createdAt,
      completedAt: row.completedAt,
    };
  }
}
