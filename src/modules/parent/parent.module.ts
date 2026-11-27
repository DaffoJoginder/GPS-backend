import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { OrganizationEntity } from '../../database/entities/organization.entity.js';
import { SchoolEntity } from '../../database/entities/school.entity.js';
import { StudentGuardianEntity } from '../../database/entities/student-guardian.entity.js';
import { StudentTransportEntity } from '../../database/entities/student-transport.entity.js';
import { StudentEntity } from '../../database/entities/student.entity.js';
import { TripEntity } from '../../database/entities/trip.entity.js';
import { UserEntity } from '../../database/entities/user.entity.js';
import { VehicleLiveStatusEntity } from '../../database/entities/vehicle-live-status.entity.js';
import { VehicleStaffEntity } from '../../database/entities/vehicle-staff.entity.js';
import { ParentController } from './parent.controller.js';
import { PARENT_STORE } from './persistence/parent.store.js';
import { TypeOrmParentStore } from './persistence/typeorm-parent.store.js';
import { ParentService } from './services/parent.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      StudentGuardianEntity,
      StudentEntity,
      StudentTransportEntity,
      TripEntity,
      VehicleLiveStatusEntity,
      VehicleStaffEntity,
      OrganizationEntity,
      SchoolEntity,
      UserEntity,
    ]),
  ],
  controllers: [ParentController],
  providers: [ParentService, { provide: PARENT_STORE, useClass: TypeOrmParentStore }],
})
export class ParentModule {}
