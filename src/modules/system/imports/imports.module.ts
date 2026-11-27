import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ImportJobEntity } from '../../../database/entities/import-job.entity.js';
import { ImportsController } from './imports.controller.js';
import { IMPORTS_STORE } from './persistence/imports.store.js';
import { TypeOrmImportsStore } from './persistence/typeorm-imports.store.js';
import { ImportJobsService } from './services/import-jobs.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([ImportJobEntity])],
  controllers: [ImportsController],
  providers: [ImportJobsService, { provide: IMPORTS_STORE, useClass: TypeOrmImportsStore }],
  exports: [ImportJobsService],
})
export class ImportsModule {}
