import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { isDemoSeedEnabled } from '../../../common/utils/demo-seed.util.js';
import { logSeed } from '../../../common/utils/dev-log.util.js';
import { STUDENTS_STORE, type StudentsStore } from '../persistence/students.store.js';

const SCHOOL_A_ID = '7f3d2a1b-9c8e-4d6f-b012-345678901234';

@Injectable()
export class StudentsBootstrapService implements OnModuleInit {
  private readonly logger = new Logger(StudentsBootstrapService.name);

  constructor(@Inject(STUDENTS_STORE) private readonly store: StudentsStore) {}

  async onModuleInit() {
    if (!isDemoSeedEnabled()) return;
    const school = await this.store.findSchoolById(SCHOOL_A_ID);
    if (!school) return;

    const asha = await this.store.findUserByPhone(school.organizationId, '+919812345678');
    const route = await this.store.findRouteByCode(school.id, 'R1-AM');
    const routeStops = route ? await this.store.listRouteStops(route.id) : [];
    const gate3 = routeStops.find((row) => row.name?.startsWith('Gate 3'));

    const siblings = [
      { admissionNo: 'A001', firstName: 'Aarav', lastName: 'Sharma', className: '5', section: 'B' },
      { admissionNo: 'A002', firstName: 'Diya', lastName: 'Sharma', className: '5', section: 'B' },
    ];

    for (const demo of siblings) {
      let student = await this.store.findStudentByAdmission(school.id, demo.admissionNo);
      if (!student) {
        student = await this.store.insertStudent({
          organizationId: school.organizationId,
          schoolId: school.id,
          ...demo,
          status: 'ACTIVE',
        });
      }
      if (asha) {
        const existing = await this.store.findGuardianLink(student.id, asha.id);
        if (!existing) {
          await this.store.insertGuardianLink({
            studentId: student.id,
            userId: asha.id,
            relation: 'MOTHER',
            isPrimary: true,
            receivesAlerts: true,
          });
        }
      }
      if (route && gate3) {
        const already = await this.store.listAssignmentsForStudent(student.id);
        if (!already.some((row) => row.validTo == null)) {
          await this.store.insertTransportAssignment({
            studentId: student.id,
            pickupRouteId: route.id,
            pickupStopId: gate3.stopId,
            dropRouteId: route.id,
            dropStopId: gate3.stopId,
            validFrom: '2026-09-01',
            validTo: null,
          });
        }
      }
    }

    const active = await this.store.syncSchoolStudentCount(school.id);
    logSeed(this.logger, `Seeded demo siblings A001/A002 (${active} active)`);
  }
}
