import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ACCESS_ENTITIES, AUTH_ENTITIES, PLATFORM_ENTITIES } from '../../database/entities/index.js';
import { AuthModule } from '../auth/auth.module.js';
import { BillingModule } from '../billing/billing.module.js';
import { MeController } from './me.controller.js';
import { PermissionsController } from './permissions.controller.js';
import { RolesController } from './roles.controller.js';
import { UsersController } from './users.controller.js';
import { ACCESS_STORE } from './persistence/access.store.js';
import { TypeOrmAccessStore } from './persistence/typeorm-access.store.js';
import { AbilityService } from './services/ability.service.js';
import { AccessBootstrapService } from './services/access-bootstrap.service.js';
import { PermissionsService } from './services/permissions.service.js';
import { RolesService } from './services/roles.service.js';
import { UsersService } from './services/users.service.js';

@Module({
  imports: [
    forwardRef(() => AuthModule),
    BillingModule,
    TypeOrmModule.forFeature([...ACCESS_ENTITIES, ...AUTH_ENTITIES, ...PLATFORM_ENTITIES]),
  ],
  controllers: [PermissionsController, RolesController, UsersController, MeController],
  providers: [
    AbilityService,
    PermissionsService,
    RolesService,
    UsersService,
    AccessBootstrapService,
    { provide: ACCESS_STORE, useClass: TypeOrmAccessStore },
  ],
  exports: [AbilityService, ACCESS_STORE],
})
export class AccessModule {}
