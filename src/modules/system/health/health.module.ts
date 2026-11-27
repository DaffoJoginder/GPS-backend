import { Module } from '@nestjs/common';
import { HealthController } from './health.controller.js';
import { HEALTH_STORE } from './persistence/health.store.js';
import { TypeOrmHealthStore } from './persistence/typeorm-health.store.js';
import { HealthService } from './services/health.service.js';

@Module({
  controllers: [HealthController],
  providers: [HealthService, { provide: HEALTH_STORE, useClass: TypeOrmHealthStore }],
})
export class HealthModule {}
