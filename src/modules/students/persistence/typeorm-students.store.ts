import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Repository } from 'typeorm';
import { ImportJobEntity } from '../../../database/entities/import-job.entity.js';
import { RouteStopEntity } from '../../../database/entities/route-stop.entity.js';
import { RouteEntity } from '../../../database/entities/route.entity.js';
import { SchoolEntity } from '../../../database/entities/school.entity.js';
import { SchoolStudentProfileEntity } from '../../../database/entities/school-student-profile.entity.js';
import { StudentGuardianEntity } from '../../../database/entities/student-guardian.entity.js';
import { StudentTransportEntity } from '../../../database/entities/student-transport.entity.js';
import { StudentEntity } from '../../../database/entities/student.entity.js';
import { SubscriptionEntity } from '../../../database/entities/subscription.entity.js';
import { TripAttendanceEntity } from '../../../database/entities/trip-attendance.entity.js';
import { TripEntity } from '../../../database/entities/trip.entity.js';
import { UserEntity } from '../../../database/entities/user.entity.js';
import { VehicleEntity } from '../../../database/entities/vehicle.entity.js';
import { findCurrentSubscription } from '../../billing/utils/current-subscription.util.js';
import type {
  StudentsAttendance,
  StudentsAttendanceInsert,
  StudentsGuardianInsert,
  StudentsGuardianLink,
  StudentsGuardianPatch,
  StudentsImportJob,
  StudentsImportJobComplete,
  StudentsImportJobInsert,
  StudentsListQuery,
  StudentsParentInsert,
  StudentsRoute,
  StudentsRouteStop,
  StudentsSchool,
  StudentsStore,
  StudentsStudent,
  StudentsStudentInsert,
  StudentsStudentPatch,
  StudentsTransport,
  StudentsTransportInsert,
  StudentsTrip,
  StudentsUser,
} from './students.store.js';

@Injectable()
export class TypeOrmStudentsStore implements StudentsStore {
  constructor(
    @InjectRepository(StudentEntity) private readonly students: Repository<StudentEntity>,
    @InjectRepository(StudentGuardianEntity) private readonly guardians: Repository<StudentGuardianEntity>,
    @InjectRepository(StudentTransportEntity) private readonly assignments: Repository<StudentTransportEntity>,
    @InjectRepository(SchoolEntity) private readonly schools: Repository<SchoolEntity>,
    @InjectRepository(SchoolStudentProfileEntity) private readonly profiles: Repository<SchoolStudentProfileEntity>,
    @InjectRepository(SubscriptionEntity) private readonly subscriptions: Repository<SubscriptionEntity>,
    @InjectRepository(UserEntity) private readonly users: Repository<UserEntity>,
    @InjectRepository(RouteEntity) private readonly routes: Repository<RouteEntity>,
    @InjectRepository(RouteStopEntity) private readonly routeStops: Repository<RouteStopEntity>,
    @InjectRepository(TripEntity) private readonly trips: Repository<TripEntity>,
    @InjectRepository(VehicleEntity) private readonly vehicles: Repository<VehicleEntity>,
    @InjectRepository(TripAttendanceEntity) private readonly attendance: Repository<TripAttendanceEntity>,
    @InjectRepository(ImportJobEntity) private readonly jobs: Repository<ImportJobEntity>,
  ) {}

  async listStudents(query: StudentsListQuery): Promise<{ rows: StudentsStudent[]; total: number }> {
    const qb = this.students
      .createQueryBuilder('student')
      .where('student.organization_id = :orgId', { orgId: query.organizationId });
    if (query.guardianStudentIds) {
      qb.andWhere('student.id IN (:...ids)', { ids: query.guardianStudentIds });
    }
    if (query.schoolIds) qb.andWhere('student.site_id IN (:...schoolIds)', { schoolIds: query.schoolIds });
    if (query.schoolId) qb.andWhere('student.site_id = :schoolId', { schoolId: query.schoolId });
    if (query.activeOnly) qb.andWhere('student.status = :active', { active: 'ACTIVE' });
    if (query.status) qb.andWhere('student.status = :status', { status: query.status });
    if (query.className) qb.andWhere('student.class = :klass', { klass: query.className });
    if (query.search) {
      qb.andWhere(
        '(student.first_name ILIKE :q OR student.last_name ILIKE :q OR student.external_id ILIKE :q)',
        { q: `%${query.search}%` },
      );
    }
    if (query.routeId || query.stopId) {
      qb.innerJoin(StudentTransportEntity, 'asgn', 'asgn.passenger_id = student.id AND asgn.valid_to IS NULL');
      if (query.routeId) {
        qb.andWhere('(asgn.pickup_route_id = :routeId OR asgn.drop_route_id = :routeId)', { routeId: query.routeId });
      }
      if (query.stopId) {
        qb.andWhere('(asgn.pickup_stop_id = :stopId OR asgn.drop_stop_id = :stopId)', { stopId: query.stopId });
      }
    }
    const sortColumn =
      query.sortField === 'className'
        ? 'student.class'
        : query.sortField === 'admissionNo'
          ? 'student.external_id'
          : query.sortField === 'createdAt'
            ? 'student.created_at'
            : 'student.first_name';
    qb.orderBy(sortColumn, query.sortDirection);
    const [rows, total] = await qb.skip(query.skip).take(query.take).getManyAndCount();
    return { rows: rows.map((row) => this.toStudent(row)), total };
  }

  async findStudentById(id: string): Promise<StudentsStudent | null> {
    const row = await this.students.findOneBy({ id });
    return row ? this.toStudent(row) : null;
  }

  async listGuardianUserIds(studentId: string): Promise<string[]> {
    const rows = await this.guardians.find({ where: { studentId } });
    return rows.map((row) => row.userId);
  }

  async listGuardianStudentIds(userId: string): Promise<string[]> {
    const rows = await this.guardians.find({ where: { userId } });
    return rows.map((row) => row.studentId);
  }

  async findSchoolInOrg(schoolId: string, organizationId: string): Promise<StudentsSchool | null> {
    const row = await this.schools.findOneBy({ id: schoolId, organizationId });
    return row ? { id: row.id, organizationId: row.organizationId } : null;
  }

  async findStudentByAdmission(schoolId: string, admissionNo: string): Promise<StudentsStudent | null> {
    const row = await this.students.findOneBy({ schoolId, admissionNo });
    return row ? this.toStudent(row) : null;
  }

  async insertStudent(input: StudentsStudentInsert): Promise<StudentsStudent> {
    return this.toStudent(await this.students.save(this.students.create(input)));
  }

  async updateStudent(id: string, patch: StudentsStudentPatch): Promise<StudentsStudent> {
    const row = await this.students.findOneByOrFail({ id });
    Object.assign(row, patch);
    return this.toStudent(await this.students.save(row));
  }

  async upsertSchoolProfile(student: StudentsStudent): Promise<void> {
    await this.profiles.upsert(
      {
        passengerId: student.id,
        siteId: student.schoolId,
        admissionNo: student.admissionNo,
        className: student.className || null,
        section: student.section,
        board: null,
      },
      ['passengerId'],
    );
  }

  async syncSchoolStudentCount(schoolId: string): Promise<number> {
    const students = await this.students.count({ where: { schoolId, status: 'ACTIVE' } });
    await this.schools.update({ id: schoolId }, { students });
    return students;
  }

  countActiveStudentsInOrg(organizationId: string): Promise<number> {
    return this.students.count({ where: { organizationId, status: 'ACTIVE' } });
  }

  async findStudentPlanLimit(organizationId: string): Promise<number | null> {
    const sub = await findCurrentSubscription(this.subscriptions, organizationId);
    return sub?.plan?.limits?.students ?? null;
  }

  async listGuardianExtras(studentIds: string[]): Promise<StudentsGuardianLink[]> {
    if (!studentIds.length) return [];
    const rows = await this.guardians.find({ where: { studentId: In(studentIds) }, relations: ['user'] });
    return rows.map((row) => this.toGuardian(row));
  }

  async listActiveTransportExtras(studentIds: string[]): Promise<StudentsTransport[]> {
    if (!studentIds.length) return [];
    const rows = await this.assignments.find({
      where: { studentId: In(studentIds), validTo: IsNull() },
      relations: ['pickupRoute', 'pickupStop', 'dropRoute', 'dropStop'],
    });
    return rows.map((row) => this.toTransport(row));
  }

  async listGuardiansForStudent(studentId: string): Promise<StudentsGuardianLink[]> {
    const rows = await this.guardians.find({ where: { studentId }, relations: ['user'] });
    return rows.map((row) => this.toGuardian(row));
  }

  async findUserByPhone(organizationId: string, phone: string): Promise<StudentsUser | null> {
    const row = await this.users.findOneBy({ organizationId, phone });
    return row ? this.toUser(row) : null;
  }

  async insertParentUser(input: StudentsParentInsert): Promise<StudentsUser> {
    const saved = await this.users.save(
      this.users.create({
        organizationId: input.organizationId,
        name: input.name,
        email: null,
        phone: input.phone,
        passwordHash: null,
        status: 'ACTIVE',
        persona: 'rider',
        scope: 'ORG',
        schoolIds: [],
        permissions: input.permissions,
        tokenVersion: 0,
      }),
    );
    return this.toUser(saved);
  }

  async findGuardianLink(studentId: string, userId: string): Promise<StudentsGuardianLink | null> {
    const row = await this.guardians.findOneBy({ studentId, userId });
    return row ? this.toGuardian(row) : null;
  }

  async insertGuardianLink(input: StudentsGuardianInsert): Promise<StudentsGuardianLink> {
    return this.toGuardian(await this.guardians.save(this.guardians.create(input)));
  }

  async updateGuardianLink(id: string, patch: StudentsGuardianPatch): Promise<void> {
    const row = await this.guardians.findOneByOrFail({ id });
    Object.assign(row, patch);
    await this.guardians.save(row);
  }

  async clearPrimaryGuardians(studentId: string): Promise<void> {
    await this.guardians.update({ studentId }, { isPrimary: false });
  }

  async hasActiveTransport(studentId: string): Promise<boolean> {
    return this.assignments.existsBy({ studentId, validTo: IsNull() });
  }

  async findGuardianLinkWithUser(id: string): Promise<StudentsGuardianLink | null> {
    const row = await this.guardians.findOne({ where: { id }, relations: ['user'] });
    return row ? this.toGuardian(row) : null;
  }

  async deleteGuardianLink(id: string): Promise<void> {
    const row = await this.guardians.findOneByOrFail({ id });
    await this.guardians.remove(row);
  }

  async findActiveTransport(studentId: string): Promise<StudentsTransport | null> {
    const row = await this.assignments.findOne({
      where: { studentId, validTo: IsNull() },
      relations: ['pickupRoute', 'pickupStop', 'dropRoute', 'dropStop'],
    });
    return row ? this.toTransport(row) : null;
  }

  async findRouteById(id: string): Promise<StudentsRoute | null> {
    const row = await this.routes.findOneBy({ id });
    return row ? { id: row.id, schoolId: row.schoolId, code: row.code } : null;
  }

  async listStopIdsOnRoute(routeId: string): Promise<string[]> {
    const rows = await this.routeStops.find({ where: { routeId } });
    return rows.map((row) => row.stopId);
  }

  async closeActiveAssignments(studentId: string, validTo: string): Promise<void> {
    const open = await this.assignments.find({ where: { studentId, validTo: IsNull() } });
    for (const row of open) {
      row.validTo = validTo;
      await this.assignments.save(row);
    }
  }

  async insertTransportAssignment(input: StudentsTransportInsert): Promise<StudentsTransport> {
    return this.toTransport(await this.assignments.save(this.assignments.create(input)));
  }

  async findTripForBoarding(tripId: string): Promise<StudentsTrip | null> {
    const row = await this.trips.findOne({ where: { id: tripId }, relations: ['route', 'vehicle'] });
    if (!row) return null;
    return {
      id: row.id,
      organizationId: row.organizationId,
      routeId: row.routeId,
      vehicleId: row.vehicleId,
      driverId: row.driverId,
      attendantId: row.attendantId,
      status: row.status,
      startedAt: row.startedAt,
      endedAt: row.endedAt,
      route: row.route ? { direction: row.route.direction, name: row.route.name } : null,
    };
  }

  async listRouteStops(routeId: string): Promise<StudentsRouteStop[]> {
    const rows = await this.routeStops.find({
      where: { routeId },
      relations: ['stop'],
      order: { sequence: 'ASC' },
    });
    return rows.map((row) => ({
      stopId: row.stopId,
      sequence: row.sequence,
      name: row.stop?.name,
    }));
  }

  async listActiveAssignmentsOnRoute(
    routeId: string,
    direction: 'PICKUP' | 'DROP',
  ): Promise<{ studentId: string; pickupStopId: string; dropStopId: string }[]> {
    const rows = await this.assignments.find({
      where:
        direction === 'DROP'
          ? { dropRouteId: routeId, validTo: IsNull() }
          : { pickupRouteId: routeId, validTo: IsNull() },
    });
    return rows.map((row) => ({
      studentId: row.studentId,
      pickupStopId: row.pickupStopId,
      dropStopId: row.dropStopId,
    }));
  }

  async listActiveStudentsByIds(ids: string[]): Promise<StudentsStudent[]> {
    if (!ids.length) return [];
    const rows = await this.students.find({ where: { id: In(ids), status: 'ACTIVE' } });
    return rows.map((row) => this.toStudent(row));
  }

  async findVehicleSeating(vehicleId: string): Promise<number | null> {
    const row = await this.vehicles.findOneBy({ id: vehicleId });
    return row?.seatingCapacity ?? null;
  }

  async listAttendanceEvents(tripId: string): Promise<StudentsAttendance[]> {
    const rows = await this.attendance.find({ where: { tripId } });
    return rows.map((row) => ({ studentId: row.studentId, event: row.event }));
  }

  async findStudentInOrg(id: string, organizationId: string): Promise<StudentsStudent | null> {
    const row = await this.students.findOneBy({ id, organizationId });
    return row ? this.toStudent(row) : null;
  }

  async listStudentAttendanceOnTrip(tripId: string, studentId: string): Promise<StudentsAttendance[]> {
    const rows = await this.attendance.find({ where: { tripId, studentId } });
    return rows.map((row) => ({ studentId: row.studentId, event: row.event }));
  }

  async insertAttendanceMark(input: StudentsAttendanceInsert): Promise<void> {
    await this.attendance.save(this.attendance.create(input));
  }

  async insertImportJob(input: StudentsImportJobInsert): Promise<StudentsImportJob> {
    const saved = await this.jobs.save(
      this.jobs.create({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        jobType: 'STUDENTS',
        status: 'PROCESSING',
        progress: 0,
        totalRows: input.totalRows,
        committed: 0,
        failed: input.failed,
      }),
    );
    return this.toJob(saved);
  }

  async completeImportJob(id: string, patch: StudentsImportJobComplete): Promise<StudentsImportJob> {
    const row = await this.jobs.findOneByOrFail({ id });
    row.committed = patch.committed;
    row.failed = patch.failed;
    row.progress = 100;
    row.status = 'COMPLETED';
    row.errorCsv = patch.errorCsv;
    row.completedAt = new Date();
    return this.toJob(await this.jobs.save(row));
  }

  async findImportJob(id: string, organizationId?: string): Promise<StudentsImportJob | null> {
    const row = await this.jobs.findOneBy({ id, organizationId });
    return row ? this.toJob(row) : null;
  }

  async findRouteByCode(schoolId: string, code: string): Promise<StudentsRoute | null> {
    const row = await this.routes.findOneBy({ schoolId, code });
    return row ? { id: row.id, schoolId: row.schoolId, code: row.code } : null;
  }

  async findRouteStopByName(
    routeId: string,
    stopName: string,
  ): Promise<{ routeId: string; stopId: string } | null> {
    const stops = await this.routeStops.find({ where: { routeId }, relations: ['stop'] });
    const match = stops.find((row) => row.stop?.name.toLowerCase() === stopName.toLowerCase());
    return match ? { routeId, stopId: match.stopId } : null;
  }

  async findSchoolById(id: string): Promise<StudentsSchool | null> {
    const row = await this.schools.findOneBy({ id });
    return row ? { id: row.id, organizationId: row.organizationId } : null;
  }

  async listAssignmentsForStudent(studentId: string): Promise<StudentsTransport[]> {
    const rows = await this.assignments.find({ where: { studentId } });
    return rows.map((row) => this.toTransport(row));
  }

  private toStudent(row: StudentEntity): StudentsStudent {
    return {
      id: row.id,
      organizationId: row.organizationId,
      schoolId: row.schoolId,
      admissionNo: row.admissionNo,
      firstName: row.firstName,
      lastName: row.lastName,
      className: row.className,
      section: row.section,
      photoUrl: row.photoUrl,
      status: row.status,
    };
  }

  private toGuardian(row: StudentGuardianEntity): StudentsGuardianLink {
    return {
      id: row.id,
      studentId: row.studentId,
      userId: row.userId,
      relation: row.relation,
      isPrimary: row.isPrimary,
      receivesAlerts: row.receivesAlerts,
      user: row.user ? { name: row.user.name, phone: row.user.phone } : undefined,
    };
  }

  private toTransport(row: StudentTransportEntity): StudentsTransport {
    return {
      id: row.id,
      studentId: row.studentId,
      pickupRouteId: row.pickupRouteId,
      pickupStopId: row.pickupStopId,
      dropRouteId: row.dropRouteId,
      dropStopId: row.dropStopId,
      validFrom: row.validFrom,
      validTo: row.validTo,
      pickupRouteCode: row.pickupRoute?.code,
      pickupRouteName: row.pickupRoute?.name,
      pickupStopName: row.pickupStop?.name,
      dropRouteCode: row.dropRoute?.code,
      dropRouteName: row.dropRoute?.name,
      dropStopName: row.dropStop?.name,
    };
  }

  private toUser(row: UserEntity): StudentsUser {
    return { id: row.id, organizationId: row.organizationId, name: row.name, phone: row.phone };
  }

  private toJob(row: ImportJobEntity): StudentsImportJob {
    return {
      id: row.id,
      organizationId: row.organizationId,
      schoolId: row.schoolId,
      jobType: row.jobType,
      status: row.status,
      progress: row.progress,
      totalRows: row.totalRows,
      committed: row.committed,
      failed: row.failed,
      errorCsv: row.errorCsv,
    };
  }
}
