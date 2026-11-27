import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { OrganizationEntity } from '../../database/entities/organization.entity.js';
import { PlanEntity } from '../../database/entities/plan.entity.js';
import { SchoolHolidayEntity } from '../../database/entities/school-holiday.entity.js';
import { SchoolEntity } from '../../database/entities/school.entity.js';
import { SubscriptionEntity } from '../../database/entities/subscription.entity.js';
import { SCHOOLS_STORE } from './persistence/schools.store.js';
import { TypeOrmSchoolsStore } from './persistence/typeorm-schools.store.js';
import { OrganizationController } from './organization.controller.js';
import { SchoolsController } from './schools.controller.js';
import { OrganizationProfileService } from './services/organization-profile.service.js';
import { SchoolsBootstrapService } from './services/schools-bootstrap.service.js';
import { SchoolsService } from './services/schools.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      SchoolEntity,
      SchoolHolidayEntity,
      OrganizationEntity,
      SubscriptionEntity,
      PlanEntity,
    ]),
  ],
  controllers: [SchoolsController, OrganizationController],
  providers: [
    SchoolsService,
    OrganizationProfileService,
    SchoolsBootstrapService,
    { provide: SCHOOLS_STORE, useClass: TypeOrmSchoolsStore },
  ],
})
export class SchoolsModule {}
