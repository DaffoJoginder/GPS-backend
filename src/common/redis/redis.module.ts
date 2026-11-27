import { Global, Module } from '@nestjs/common';
import { JobLockService } from '../jobs/job-lock.service.js';
import { RedisService } from './redis.service.js';

@Global()
@Module({
  providers: [RedisService, JobLockService],
  exports: [RedisService, JobLockService],
})
export class RedisModule {}
