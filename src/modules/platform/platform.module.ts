import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ACCESS_ENTITIES, AUTH_ENTITIES, PLATFORM_ENTITIES } from '../../database/entities/index.js';
import { AccessModule } from '../access/access.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { BillingModule } from '../billing/billing.module.js';
import { DevicesController } from './devices.controller.js';
import { OrganizationsController } from './organizations.controller.js';
import { PlansController } from './plans.controller.js';
import { PlatformDashboardController } from './platform-dashboard.controller.js';
import { PlatformUsersController } from './platform-users.controller.js';
import { PLATFORM_STORE } from './persistence/platform.store.js';
import { TypeOrmPlatformStore } from './persistence/typeorm-platform.store.js';
import { DevicesService } from './services/devices.service.js';
import { OrganizationsService } from './services/organizations.service.js';
import { PlansService } from './services/plans.service.js';
import { PlatformDashboardService } from './services/platform-dashboard.service.js';
import { PlatformUsersService } from './services/platform-users.service.js';

@Module({
  imports: [
    AuthModule,
    AccessModule,
    BillingModule,
    TypeOrmModule.forFeature([...AUTH_ENTITIES, ...PLATFORM_ENTITIES, ...ACCESS_ENTITIES]),
  ],
  controllers: [
    OrganizationsController,
    PlansController,
    DevicesController,
    PlatformUsersController,
    PlatformDashboardController,
  ],
  providers: [
    OrganizationsService,
    PlansService,
    DevicesService,
    PlatformUsersService,
    PlatformDashboardService,
    { provide: PLATFORM_STORE, useClass: TypeOrmPlatformStore },
  ],
  exports: [OrganizationsService],
})
export class PlatformModule {}
