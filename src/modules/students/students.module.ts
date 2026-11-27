import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { STUDENT_ENTITIES } from '../../database/entities/index.js';
import { PlanEntity } from '../../database/entities/plan.entity.js';
import { RouteStopEntity } from '../../database/entities/route-stop.entity.js';
import { RouteEntity } from '../../database/entities/route.entity.js';
import { SchoolEntity } from '../../database/entities/school.entity.js';
import { StopEntity } from '../../database/entities/stop.entity.js';
import { SubscriptionEntity } from '../../database/entities/subscription.entity.js';
import { TripEntity } from '../../database/entities/trip.entity.js';
import { UserEntity } from '../../database/entities/user.entity.js';
import { VehicleEntity } from '../../database/entities/vehicle.entity.js';
import { ImportJobsController } from './import-jobs.controller.js';
import { StudentsController } from './students.controller.js';
import { TripBoardingController } from './trip-boarding.controller.js';
import { STUDENTS_STORE } from './persistence/students.store.js';
import { TypeOrmStudentsStore } from './persistence/typeorm-students.store.js';
import { BoardingService } from './services/boarding.service.js';
import { GuardiansService } from './services/guardians.service.js';
import { LeavesService } from './services/leaves.service.js';
import { StudentImportService } from './services/student-import.service.js';
import { StudentsBootstrapService } from './services/students-bootstrap.service.js';
import { StudentsService } from './services/students.service.js';
import { TransportAssignmentService } from './services/transport-assignment.service.js';
import { NotificationsModule } from '../notifications/notifications.module.js';

@Module({
  imports: [
    NotificationsModule,
    TypeOrmModule.forFeature([
      ...STUDENT_ENTITIES,
      SchoolEntity,
      UserEntity,
      RouteEntity,
      RouteStopEntity,
      StopEntity,
      TripEntity,
      VehicleEntity,
      SubscriptionEntity,
      PlanEntity,
    ]),
  ],
  controllers: [StudentsController, ImportJobsController, TripBoardingController],
  providers: [
    StudentsService,
    GuardiansService,
    TransportAssignmentService,
    LeavesService,
    StudentImportService,
    BoardingService,
    StudentsBootstrapService,
    { provide: STUDENTS_STORE, useClass: TypeOrmStudentsStore },
  ],
  exports: [StudentsService, BoardingService],
})
export class StudentsModule {}
