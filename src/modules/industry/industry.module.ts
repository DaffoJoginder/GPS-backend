import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  ACCESS_ENTITIES,
  AUTH_ENTITIES,
  FLEET_ENTITIES,
  PLATFORM_ENTITIES,
  STUDENT_ENTITIES,
} from '../../database/entities/index.js';
import { AccessModule } from '../access/access.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { INDUSTRY_STORE } from './persistence/industry.store.js';
import { TypeOrmIndustryStore } from './persistence/typeorm-industry.store.js';
import { IndustryBootstrapService } from './services/industry-bootstrap.service.js';

@Module({
  imports: [
    AuthModule,
    AccessModule,
    TypeOrmModule.forFeature([
      ...AUTH_ENTITIES,
      ...PLATFORM_ENTITIES,
      ...ACCESS_ENTITIES,
      ...FLEET_ENTITIES,
      ...STUDENT_ENTITIES,
    ]),
  ],
  providers: [
    IndustryBootstrapService,
    { provide: INDUSTRY_STORE, useClass: TypeOrmIndustryStore },
  ],
})
export class IndustryModule {}
