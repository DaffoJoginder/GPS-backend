import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditLogEntity } from '../../../database/entities/audit-log.entity.js';
import { OutboxModule } from '../outbox/outbox.module.js';
import { AuditLogsController } from './audit-logs.controller.js';
import { AUDIT_STORE } from './persistence/audit.store.js';
import { TypeOrmAuditStore } from './persistence/typeorm-audit.store.js';
import { AuditLogService } from './services/audit-log.service.js';

@Module({
  imports: [OutboxModule, TypeOrmModule.forFeature([AuditLogEntity])],
  controllers: [AuditLogsController],
  providers: [AuditLogService, { provide: AUDIT_STORE, useClass: TypeOrmAuditStore }],
  exports: [AuditLogService],
})
export class AuditModule {}
