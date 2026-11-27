import { Module } from '@nestjs/common';
import { BillingModule } from '../../billing/billing.module.js';
import { PlatformModule } from '../../platform/platform.module.js';
import { OutboxModule } from '../outbox/outbox.module.js';
import { JOBS_STORE } from './persistence/jobs.store.js';
import { TypeOrmJobsStore } from './persistence/typeorm-jobs.store.js';
import { SystemJobsService } from './services/system-jobs.service.js';

@Module({
  imports: [BillingModule, OutboxModule, PlatformModule],
  providers: [SystemJobsService, { provide: JOBS_STORE, useClass: TypeOrmJobsStore }],
})
export class JobsModule {}
