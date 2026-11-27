import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, IsNull, Not, Repository } from 'typeorm';
import type { RouteDirection } from '../dto/create-route.dto.js';
import { RouteStopEntity } from '../../../database/entities/route-stop.entity.js';
import { RouteEntity } from '../../../database/entities/route.entity.js';
import { SchoolHolidayEntity } from '../../../database/entities/school-holiday.entity.js';
import { SchoolEntity } from '../../../database/entities/school.entity.js';
import { StopEntity } from '../../../database/entities/stop.entity.js';
import { StudentEntity } from '../../../database/entities/student.entity.js';
import { StudentTransportEntity } from '../../../database/entities/student-transport.entity.js';
import { TripStopEventEntity } from '../../../database/entities/trip-stop-event.entity.js';
import { TripEntity } from '../../../database/entities/trip.entity.js';
import { UserEntity } from '../../../database/entities/user.entity.js';
import { VehicleStaffEntity } from '../../../database/entities/vehicle-staff.entity.js';
import { VehicleEntity } from '../../../database/entities/vehicle.entity.js';
import type {
  TransportHoliday,
  TransportListRoutesQuery,
  TransportListStopsQuery,
  TransportListTripsQuery,
  TransportRoute,
  TransportRouteInsert,
  TransportRoutePatch,
  TransportRouteStop,
  TransportRouteStopReplace,
  TransportSchool,
  TransportScheduledTripInsert,
  TransportStop,
  TransportStopEventPatch,
  TransportStopInsert,
  TransportStopPatch,
  TransportStore,
  TransportStudent,
  TransportStudentAssignment,
  TransportTrip,
  TransportTripEventInsert,
  TransportTripPatch,
  TransportVehicle,
  TransportVehicleStaff,
} from './transport.store.js';

@Injectable()
export class TypeOrmTransportStore implements TransportStore {
  constructor(
    @InjectRepository(StopEntity) private readonly stops: Repository<StopEntity>,
    @InjectRepository(SchoolEntity) private readonly schools: Repository<SchoolEntity>,
    @InjectRepository(RouteStopEntity) private readonly routeStops: Repository<RouteStopEntity>,
    @InjectRepository(RouteEntity) private readonly routes: Repository<RouteEntity>,
    @InjectRepository(VehicleEntity) private readonly vehicles: Repository<VehicleEntity>,
    @InjectRepository(TripEntity) private readonly trips: Repository<TripEntity>,
    @InjectRepository(StudentTransportEntity) private readonly assignments: Repository<StudentTransportEntity>,
    @InjectRepository(StudentEntity) private readonly students: Repository<StudentEntity>,
    @InjectRepository(TripStopEventEntity) private readonly events: Repository<TripStopEventEntity>,
    @InjectRepository(UserEntity) private readonly users: Repository<UserEntity>,
    @InjectRepository(SchoolHolidayEntity) private readonly holidays: Repository<SchoolHolidayEntity>,
    @InjectRepository(VehicleStaffEntity) private readonly vehicleStaff: Repository<VehicleStaffEntity>,
    private readonly dataSource: DataSource,
  ) {}

  async listStops(query: TransportListStopsQuery): Promise<{ rows: TransportStop[]; total: number }> {
    const qb = this.stops
      .createQueryBuilder('stop')
      .where('stop.organization_id = :orgId', { orgId: query.organizationId })
      .andWhere("stop.kind = 'STOP'");
    if (query.schoolIds) qb.andWhere('stop.site_id IN (:...schoolIds)', { schoolIds: query.schoolIds });
    if (query.schoolId) qb.andWhere('stop.site_id = :schoolId', { schoolId: query.schoolId });
    if (query.search) {
      qb.andWhere('(stop.name ILIKE :q OR stop.landmark ILIKE :q)', { q: `%${query.search}%` });
    }
    if (query.bounds) {
      qb.andWhere('stop.latitude BETWEEN :minLat AND :maxLat AND stop.longitude BETWEEN :minLng AND :maxLng', {
        minLat: query.bounds.minLat,
        maxLat: query.bounds.maxLat,
        minLng: query.bounds.minLng,
        maxLng: query.bounds.maxLng,
      });
    }
    if (query.sortField === 'name') qb.orderBy('stop.name', query.sortDirection);
    else qb.orderBy('stop.created_at', query.sortDirection);
    const [rows, total] = await qb.skip(query.skip).take(query.take).getManyAndCount();
    return { rows: rows.map((row) => this.toStop(row)), total };
  }

  async findStopById(id: string): Promise<TransportStop | null> {
    const row = await this.stops.findOneBy({ id });
    return row ? this.toStop(row) : null;
  }

  async insertStop(input: TransportStopInsert): Promise<TransportStop> {
    return this.toStop(await this.stops.save(this.stops.create(input)));
  }

  async updateStop(id: string, patch: TransportStopPatch): Promise<TransportStop> {
    const row = await this.stops.findOneByOrFail({ id });
    Object.assign(row, patch);
    return this.toStop(await this.stops.save(row));
  }

  async deleteStop(id: string): Promise<void> {
    const row = await this.stops.findOneByOrFail({ id });
    await this.stops.remove(row);
  }

  isStopOnAnyRoute(stopId: string): Promise<boolean> {
    return this.routeStops.existsBy({ stopId });
  }

  async findSchoolAnchor(schoolId: string): Promise<TransportStop | null> {
    const row = await this.stops.findOneBy({ schoolId, kind: 'SCHOOL' });
    return row ? this.toStop(row) : null;
  }

  async findSchoolInOrg(schoolId: string, organizationId?: string): Promise<TransportSchool | null> {
    const row = await this.schools.findOneBy({
      id: schoolId,
      ...(organizationId ? { organizationId } : {}),
    });
    return row ? this.toSchool(row) : null;
  }

  async findStopsByIds(ids: string[]): Promise<TransportStop[]> {
    if (!ids.length) return [];
    const rows = await this.stops.findBy({ id: In(ids) });
    return rows.map((row) => this.toStop(row));
  }

  async listRoutes(query: TransportListRoutesQuery): Promise<{ rows: TransportRoute[]; total: number }> {
    const where: Record<string, unknown> = { organizationId: query.organizationId };
    if (query.schoolIds) where.schoolId = In(query.schoolIds);
    if (query.schoolId) where.schoolId = query.schoolId;
    if (query.shift) where.shift = query.shift;
    if (query.direction) where.direction = query.direction;
    const [rows, total] = await this.routes.findAndCount({
      where,
      relations: ['defaultVehicle'],
      order: { [query.sortField]: query.sortDirection },
      skip: query.skip,
      take: query.take,
    });
    return { rows: rows.map((row) => this.toRoute(row)), total };
  }

  async findRouteById(id: string): Promise<TransportRoute | null> {
    const row = await this.routes.findOne({ where: { id }, relations: ['defaultVehicle'] });
    return row ? this.toRoute(row) : null;
  }

  hasRouteCode(schoolId: string, code: string): Promise<boolean> {
    return this.routes.existsBy({ schoolId, code });
  }

  async insertRoute(input: TransportRouteInsert): Promise<TransportRoute> {
    const saved = await this.routes.save(this.routes.create(input));
    return this.toRoute(saved);
  }

  async updateRoute(id: string, patch: TransportRoutePatch): Promise<TransportRoute> {
    const row = await this.routes.findOneByOrFail({ id });
    Object.assign(row, patch);
    await this.routes.save(row);
    return (await this.findRouteById(id))!;
  }

  async deleteRoute(id: string): Promise<void> {
    const row = await this.routes.findOneByOrFail({ id });
    await this.routes.remove(row);
  }

  hasInProgressTripOnRoute(routeId: string): Promise<boolean> {
    return this.trips.existsBy({ routeId, status: 'IN_PROGRESS' });
  }

  async listRouteStops(routeId: string): Promise<TransportRouteStop[]> {
    const rows = await this.routeStops.find({
      where: { routeId },
      relations: ['stop'],
      order: { sequence: 'ASC' },
    });
    return rows.map((row) => this.toRouteStop(row));
  }

  async replaceRouteStops(routeId: string, stops: TransportRouteStopReplace[]): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(RouteStopEntity);
      await repo.delete({ routeId });
      await repo.save(
        stops.map((item) =>
          repo.create({
            routeId,
            stopId: item.stopId,
            sequence: item.sequence,
            scheduledTime: item.scheduledTime,
          }),
        ),
      );
    });
  }

  async listActiveAssignmentsOnRoute(
    routeId: string,
    direction: RouteDirection,
  ): Promise<TransportStudentAssignment[]> {
    const rows = await this.assignments.find({
      where:
        direction === 'DROP'
          ? { dropRouteId: routeId, validTo: IsNull() }
          : { pickupRouteId: routeId, validTo: IsNull() },
    });
    return rows.map((row) => this.toAssignment(row));
  }

  async listActiveStudentsByIds(ids: string[], organizationId: string): Promise<TransportStudent[]> {
    if (!ids.length) return [];
    const rows = await this.students.find({
      where: { id: In(ids), status: 'ACTIVE', organizationId },
    });
    return rows.map((row) => ({
      id: row.id,
      admissionNo: row.admissionNo,
      firstName: row.firstName,
      lastName: row.lastName,
      className: row.className,
      section: row.section,
    }));
  }

  async findVehicleById(id: string): Promise<TransportVehicle | null> {
    const row = await this.vehicles.findOneBy({ id });
    return row ? this.toVehicle(row) : null;
  }

  async listOtherActiveRoutesOnVehicle(
    vehicleId: string,
    exceptRouteId: string,
    organizationId: string,
  ): Promise<TransportRoute[]> {
    const rows = await this.routes.find({
      where: { defaultVehicleId: vehicleId, active: true, id: Not(exceptRouteId), organizationId },
    });
    return rows.map((row) => this.toRoute(row));
  }

  async countStopsByRouteIds(routeIds: string[]): Promise<Map<string, number>> {
    const map = new Map<string, number>();
    if (!routeIds.length) return map;
    const rows = await this.routeStops
      .createQueryBuilder('rs')
      .select('rs.route_id', 'routeId')
      .addSelect('COUNT(*)', 'count')
      .where('rs.route_id IN (:...routeIds)', { routeIds })
      .groupBy('rs.route_id')
      .getRawMany<{ routeId: string; count: string }>();
    for (const row of rows) map.set(row.routeId, Number(row.count));
    return map;
  }

  async syncSchoolRouteCount(schoolId: string): Promise<void> {
    const routes = await this.routes.count({ where: { schoolId } });
    await this.schools.update({ id: schoolId }, { routes });
  }

  async syncVehicleRouteCount(vehicleId: string): Promise<void> {
    const count = await this.routes.count({ where: { defaultVehicleId: vehicleId } });
    await this.vehicles.update({ id: vehicleId }, { routes: count });
  }

  async listTripsOnDate(query: TransportListTripsQuery): Promise<{ rows: TransportTrip[]; total: number }> {
    const where: Record<string, unknown> = { organizationId: query.organizationId, tripDate: query.tripDate };
    if (query.schoolIds) where.schoolId = In(query.schoolIds);
    if (query.schoolId) where.schoolId = query.schoolId;
    if (query.status) where.status = query.status;
    const [rows, total] = await this.trips.findAndCount({
      where,
      relations: ['route', 'vehicle', 'driver'],
      order: { [query.sortField]: query.sortDirection },
      skip: query.skip,
      take: query.take,
    });
    return { rows: rows.map((row) => this.toTrip(row)), total };
  }

  async findTripById(id: string, withStops = false): Promise<TransportTrip | null> {
    const row = await this.trips.findOne({
      where: { id },
      relations: withStops
        ? ['route', 'vehicle', 'driver', 'stopEvents', 'stopEvents.stop']
        : ['route', 'vehicle', 'driver'],
    });
    return row ? this.toTrip(row) : null;
  }

  async updateTrip(id: string, patch: TransportTripPatch): Promise<TransportTrip> {
    const row = await this.trips.findOneByOrFail({ id });
    Object.assign(row, patch);
    await this.trips.save(row);
    return (await this.findTripById(id))!;
  }

  async findVehicleInOrg(id: string, organizationId: string): Promise<TransportVehicle | null> {
    const row = await this.vehicles.findOneBy({ id });
    if (!row || row.organizationId !== organizationId) return null;
    return this.toVehicle(row);
  }

  async findDriverInOrg(id: string, organizationId: string): Promise<{ id: string } | null> {
    const row = await this.users.findOneBy({ id, organizationId });
    return row ? { id: row.id } : null;
  }

  async updateStopEvent(id: string, patch: TransportStopEventPatch): Promise<void> {
    const row = await this.events.findOneByOrFail({ id });
    Object.assign(row, patch);
    await this.events.save(row);
  }

  async listOpenTrips(): Promise<TransportTrip[]> {
    const rows = await this.trips.find({ where: { status: In(['SCHEDULED', 'IN_PROGRESS']) } });
    return rows.map((row) => this.toTrip(row));
  }

  async listActiveSchools(): Promise<TransportSchool[]> {
    const rows = await this.schools.find({ where: { status: 'ACTIVE' } });
    return rows.map((row) => this.toSchool(row));
  }

  async findSchoolById(id: string): Promise<TransportSchool | null> {
    const row = await this.schools.findOneBy({ id });
    return row ? this.toSchool(row) : null;
  }

  async listHolidaysForSchool(schoolId: string): Promise<TransportHoliday[]> {
    const rows = await this.holidays.find({ where: { schoolId } });
    return rows.map((row) => ({ date: row.date, suspendsTransport: row.suspendsTransport }));
  }

  async listActiveRoutesAtSchool(schoolId: string): Promise<TransportRoute[]> {
    const rows = await this.routes.find({ where: { schoolId, active: true } });
    return rows.map((row) => this.toRoute(row));
  }

  async findTripOnRouteDate(routeId: string, tripDate: string): Promise<{ id: string } | null> {
    const row = await this.trips.findOneBy({ routeId, tripDate });
    return row ? { id: row.id } : null;
  }

  async insertScheduledTrip(input: TransportScheduledTripInsert): Promise<{ id: string }> {
    const saved = await this.trips.save(
      this.trips.create({
        ...input,
        status: 'SCHEDULED',
      }),
    );
    return { id: saved.id };
  }

  async insertTripStopEvents(events: TransportTripEventInsert[]): Promise<void> {
    await this.events.save(
      events.map((event) =>
        this.events.create({
          ...event,
          status: 'PENDING',
        }),
      ),
    );
  }

  async listStaffOnVehicle(vehicleId: string): Promise<TransportVehicleStaff[]> {
    const rows = await this.vehicleStaff.find({ where: { vehicleId }, relations: ['user'] });
    return rows.map((row) => ({ userId: row.userId, assignmentRole: row.assignmentRole }));
  }

  async findStopByName(schoolId: string, name: string): Promise<TransportStop | null> {
    const row = await this.stops.findOneBy({ schoolId, name });
    return row ? this.toStop(row) : null;
  }

  async findVehicleByRegistration(
    organizationId: string,
    registrationNumber: string,
  ): Promise<TransportVehicle | null> {
    const row = await this.vehicles.findOneBy({ organizationId, registrationNumber });
    return row ? this.toVehicle(row) : null;
  }

  async findRouteByCode(schoolId: string, code: string): Promise<TransportRoute | null> {
    const row = await this.routes.findOneBy({ schoolId, code });
    return row ? this.toRoute(row) : null;
  }

  countRouteStops(routeId: string): Promise<number> {
    return this.routeStops.count({ where: { routeId } });
  }

  async insertRouteStops(stops: (TransportRouteStopReplace & { routeId: string })[]): Promise<void> {
    await this.routeStops.save(
      stops.map((item) =>
        this.routeStops.create({
          routeId: item.routeId,
          stopId: item.stopId,
          sequence: item.sequence,
          scheduledTime: item.scheduledTime,
        }),
      ),
    );
  }

  async findHolidayOnDate(schoolId: string, date: string): Promise<{ id: string } | null> {
    const row = await this.holidays.findOneBy({ schoolId, date });
    return row ? { id: row.id } : null;
  }

  async insertHoliday(input: {
    schoolId: string;
    date: string;
    name: string;
    suspendsTransport: boolean;
  }): Promise<void> {
    await this.holidays.save(this.holidays.create(input));
  }

  async findStudentByAdmission(schoolId: string, admissionNo: string): Promise<{ id: string } | null> {
    const row = await this.students.findOneBy({ schoolId, admissionNo });
    return row ? { id: row.id } : null;
  }

  async findActiveStudentAssignment(
    studentId: string,
  ): Promise<(TransportStudentAssignment & { id: string }) | null> {
    const row = await this.assignments.findOne({ where: { studentId, validTo: IsNull() } });
    return row ? { id: row.id, ...this.toAssignment(row) } : null;
  }

  async updateStudentAssignment(
    id: string,
    patch: {
      pickupRouteId: string;
      dropRouteId: string;
      pickupStopId: string;
      dropStopId: string;
    },
  ): Promise<void> {
    const row = await this.assignments.findOneByOrFail({ id });
    Object.assign(row, patch);
    await this.assignments.save(row);
  }

  private toStop(row: StopEntity): TransportStop {
    return {
      id: row.id,
      organizationId: row.organizationId,
      schoolId: row.schoolId,
      name: row.name,
      landmark: row.landmark,
      latitude: row.latitude,
      longitude: row.longitude,
      radiusMeters: row.radiusMeters,
      kind: row.kind,
    };
  }

  private toSchool(row: SchoolEntity): TransportSchool {
    return {
      id: row.id,
      organizationId: row.organizationId,
      name: row.name,
      address: row.address,
      latitude: row.latitude,
      longitude: row.longitude,
      timezone: row.timezone,
      status: row.status,
    };
  }

  private toVehicle(row: VehicleEntity): TransportVehicle {
    return {
      id: row.id,
      organizationId: row.organizationId,
      schoolId: row.schoolId,
      registrationNumber: row.registrationNumber,
      seatingCapacity: row.seatingCapacity,
      status: row.status,
    };
  }

  private toRoute(row: RouteEntity): TransportRoute {
    return {
      id: row.id,
      organizationId: row.organizationId,
      schoolId: row.schoolId,
      code: row.code,
      name: row.name,
      shift: row.shift,
      direction: row.direction,
      daysOfWeek: row.daysOfWeek,
      defaultVehicleId: row.defaultVehicleId,
      active: row.active,
      distanceKm: row.distanceKm,
      durationMinutes: row.durationMinutes,
      polyline: row.polyline,
      defaultVehicle: row.defaultVehicle
        ? {
            id: row.defaultVehicle.id,
            registrationNumber: row.defaultVehicle.registrationNumber,
            seatingCapacity: row.defaultVehicle.seatingCapacity,
          }
        : null,
    };
  }

  private toRouteStop(row: RouteStopEntity): TransportRouteStop {
    return {
      stopId: row.stopId,
      sequence: row.sequence,
      scheduledTime: row.scheduledTime,
      stop: row.stop ? this.toStop(row.stop) : null,
    };
  }

  private toAssignment(row: StudentTransportEntity): TransportStudentAssignment {
    return {
      studentId: row.studentId,
      pickupRouteId: row.pickupRouteId,
      pickupStopId: row.pickupStopId,
      dropRouteId: row.dropRouteId,
      dropStopId: row.dropStopId,
    };
  }

  private toTrip(row: TripEntity): TransportTrip {
    return {
      id: row.id,
      organizationId: row.organizationId,
      schoolId: row.schoolId,
      routeId: row.routeId,
      tripDate: row.tripDate,
      status: row.status,
      vehicleId: row.vehicleId,
      driverId: row.driverId,
      attendantId: row.attendantId,
      plannedStart: row.plannedStart,
      plannedEnd: row.plannedEnd,
      startedAt: row.startedAt,
      endedAt: row.endedAt,
      warning: row.warning,
      route: row.route ? { name: row.route.name, code: row.route.code, direction: row.route.direction } : null,
      vehicle: row.vehicle ? { registrationNumber: row.vehicle.registrationNumber } : null,
      driver: row.driver ? { name: row.driver.name } : null,
      stopEvents: (row.stopEvents ?? []).map((event) => ({
        id: event.id,
        stopId: event.stopId,
        sequence: event.sequence,
        status: event.status,
        scheduledAt: event.scheduledAt,
        arrivedAt: event.arrivedAt,
        departedAt: event.departedAt,
        delaySeconds: event.delaySeconds,
        dwellStartedAt: event.dwellStartedAt,
        stop: {
          name: event.stop?.name ?? '',
          latitude: event.stop?.latitude ?? 0,
          longitude: event.stop?.longitude ?? 0,
          radiusMeters: event.stop?.radiusMeters ?? 0,
        },
      })),
    };
  }
}
