import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Repository } from 'typeorm';
import { OrganizationEntity } from '../../../database/entities/organization.entity.js';
import { SchoolEntity } from '../../../database/entities/school.entity.js';
import { StudentGuardianEntity } from '../../../database/entities/student-guardian.entity.js';
import { StudentTransportEntity } from '../../../database/entities/student-transport.entity.js';
import { StudentEntity } from '../../../database/entities/student.entity.js';
import { TripEntity } from '../../../database/entities/trip.entity.js';
import { UserEntity } from '../../../database/entities/user.entity.js';
import { VehicleLiveStatusEntity } from '../../../database/entities/vehicle-live-status.entity.js';
import { VehicleStaffEntity } from '../../../database/entities/vehicle-staff.entity.js';
import type {
  ParentAssignment,
  ParentDriver,
  ParentLiveStatus,
  ParentOrg,
  ParentSchool,
  ParentStore,
  ParentStudent,
  ParentTrip,
  ParentUser,
} from './parent.store.js';

@Injectable()
export class TypeOrmParentStore implements ParentStore {
  constructor(
    @InjectRepository(StudentGuardianEntity) private readonly guardians: Repository<StudentGuardianEntity>,
    @InjectRepository(StudentEntity) private readonly students: Repository<StudentEntity>,
    @InjectRepository(StudentTransportEntity) private readonly transports: Repository<StudentTransportEntity>,
    @InjectRepository(TripEntity) private readonly trips: Repository<TripEntity>,
    @InjectRepository(VehicleLiveStatusEntity) private readonly liveStatus: Repository<VehicleLiveStatusEntity>,
    @InjectRepository(VehicleStaffEntity) private readonly staff: Repository<VehicleStaffEntity>,
    @InjectRepository(OrganizationEntity) private readonly orgs: Repository<OrganizationEntity>,
    @InjectRepository(SchoolEntity) private readonly schools: Repository<SchoolEntity>,
    @InjectRepository(UserEntity) private readonly users: Repository<UserEntity>,
  ) {}

  async findLinkedActiveStudents(userId: string): Promise<ParentStudent[]> {
    const links = await this.guardians.find({ where: { userId } });
    if (!links.length) return [];
    const rows = await this.students.find({
      where: { id: In(links.map((link) => link.studentId)), status: 'ACTIVE' },
      order: { firstName: 'ASC' },
    });
    return rows.map((row) => this.toStudent(row));
  }

  async findGuardianLink(userId: string, studentId: string): Promise<{ studentId: string } | null> {
    const row = await this.guardians.findOneBy({ userId, studentId });
    return row ? { studentId: row.studentId } : null;
  }

  async findActiveStudent(studentId: string): Promise<ParentStudent | null> {
    const row = await this.students.findOneBy({ id: studentId });
    return row ? this.toStudent(row) : null;
  }

  async findCurrentAssignment(studentId: string): Promise<ParentAssignment | null> {
    const row = await this.transports.findOne({
      where: { studentId, validTo: IsNull() },
      relations: ['pickupRoute', 'pickupStop', 'dropRoute', 'dropStop'],
    });
    if (!row) return null;
    return {
      studentId: row.studentId,
      pickupRouteId: row.pickupRouteId,
      pickupStopId: row.pickupStopId,
      dropRouteId: row.dropRouteId,
      dropStopId: row.dropStopId,
      pickupRoute: row.pickupRoute ? { id: row.pickupRoute.id, code: row.pickupRoute.code, name: row.pickupRoute.name } : null,
      pickupStop: row.pickupStop ? { id: row.pickupStop.id, name: row.pickupStop.name } : null,
      dropRoute: row.dropRoute ? { id: row.dropRoute.id, code: row.dropRoute.code, name: row.dropRoute.name } : null,
      dropStop: row.dropStop ? { id: row.dropStop.id, name: row.dropStop.name } : null,
    };
  }

  async findActiveTripForRoutes(routeIds: string[]): Promise<ParentTrip | null> {
    if (!routeIds.length) return null;
    const row = await this.trips.findOne({
      where: { routeId: In(routeIds), status: 'IN_PROGRESS' },
      relations: ['route', 'vehicle', 'driver', 'stopEvents', 'stopEvents.stop'],
      order: { startedAt: 'DESC' },
    });
    return row ? this.toTrip(row, true) : null;
  }

  async findNextScheduledTripForRoutes(routeIds: string[]): Promise<ParentTrip | null> {
    if (!routeIds.length) return null;
    const row = await this.trips.findOne({
      where: { routeId: In(routeIds), status: 'SCHEDULED' },
      relations: ['route', 'vehicle'],
      order: { plannedStart: 'ASC' },
    });
    return row ? this.toTrip(row, false) : null;
  }

  async findLiveStatus(vehicleId: string): Promise<ParentLiveStatus | null> {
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

  async findPrimaryDriver(vehicleId: string): Promise<ParentDriver | null> {
    const row = await this.staff.findOne({
      where: { vehicleId, assignmentRole: 'PRIMARY' },
      relations: ['user'],
    });
    return row?.user ? { name: row.user.name, phone: row.user.phone } : null;
  }

  async findOrganization(id: string): Promise<ParentOrg | null> {
    const row = await this.orgs.findOneBy({ id });
    return row ? { defaultSettings: row.defaultSettings, contactPhone: row.contactPhone } : null;
  }

  async findSchool(id: string): Promise<ParentSchool | null> {
    const row = await this.schools.findOneBy({ id });
    return row ? { contacts: row.contacts } : null;
  }

  async requireUser(id: string): Promise<ParentUser> {
    const row = await this.users.findOneByOrFail({ id });
    return { id: row.id, name: row.name, phone: row.phone, preferredLanguage: row.preferredLanguage ?? 'en' };
  }

  async updateUserLanguage(id: string, preferredLanguage: string): Promise<void> {
    await this.users.update(id, { preferredLanguage });
  }

  private toStudent(row: StudentEntity): ParentStudent {
    return {
      id: row.id,
      organizationId: row.organizationId,
      schoolId: row.schoolId,
      firstName: row.firstName,
      lastName: row.lastName,
      admissionNo: row.admissionNo,
      className: row.className,
      section: row.section,
      status: row.status,
    };
  }

  private toTrip(row: TripEntity, withStops: boolean): ParentTrip {
    return {
      id: row.id,
      status: row.status,
      startedAt: row.startedAt,
      plannedStart: row.plannedStart,
      vehicleId: row.vehicleId,
      driverId: row.driverId,
      route: row.route
        ? { id: row.route.id, code: row.route.code, name: row.route.name, direction: row.route.direction }
        : null,
      vehicle: row.vehicle ? { id: row.vehicle.id, registrationNumber: row.vehicle.registrationNumber } : null,
      driver: row.driver ? { name: row.driver.name, phone: row.driver.phone } : null,
      stopEvents: withStops
        ? (row.stopEvents ?? []).map((event) => ({
            stopId: event.stopId,
            name: event.stop?.name ?? event.stopId,
            sequence: event.sequence,
            status: event.status,
            latitude: event.stop?.latitude ?? null,
            longitude: event.stop?.longitude ?? null,
          }))
        : [],
    };
  }
}
