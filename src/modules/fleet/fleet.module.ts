import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FLEET_ENTITIES } from '../../database/entities/index.js';
import { DeviceEntity } from '../../database/entities/device.entity.js';
import { OrganizationEntity } from '../../database/entities/organization.entity.js';
import { PlanEntity } from '../../database/entities/plan.entity.js';
import { RoleEntity } from '../../database/entities/role.entity.js';
import { SchoolEntity } from '../../database/entities/school.entity.js';
import { SubscriptionEntity } from '../../database/entities/subscription.entity.js';
import { UserRoleEntity } from '../../database/entities/user-role.entity.js';
import { UserRoleSchoolEntity } from '../../database/entities/user-role-school.entity.js';
import { UserEntity } from '../../database/entities/user.entity.js';
import { AccessModule } from '../access/access.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { DevicesController } from './devices.controller.js';
import { FLEET_STORE } from './persistence/fleet.store.js';
import { TypeOrmFleetStore } from './persistence/typeorm-fleet.store.js';
import { StaffController, VehicleStaffController } from './staff.controller.js';
import { VehiclesController } from './vehicles.controller.js';
import { FleetBootstrapService } from './services/fleet-bootstrap.service.js';
import { TenantDevicesService } from './services/devices.service.js';
import { StaffService } from './services/staff.service.js';
import { VehicleDocumentsService } from './services/vehicle-documents.service.js';
import { VehiclesService } from './services/vehicles.service.js';

@Module({
  imports: [
    AccessModule,
    AuthModule,
    TypeOrmModule.forFeature([
      ...FLEET_ENTITIES,
      DeviceEntity,
      OrganizationEntity,
      PlanEntity,
      RoleEntity,
      SchoolEntity,
      SubscriptionEntity,
      UserEntity,
      UserRoleEntity,
      UserRoleSchoolEntity,
    ]),
  ],
  controllers: [VehiclesController, DevicesController, StaffController, VehicleStaffController],
  providers: [
    VehiclesService,
    TenantDevicesService,
    StaffService,
    VehicleDocumentsService,
    FleetBootstrapService,
    { provide: FLEET_STORE, useClass: TypeOrmFleetStore },
  ],
  exports: [VehiclesService, TenantDevicesService],
})
export class FleetModule {}
