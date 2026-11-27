import { Module, OnModuleInit } from '@nestjs/common';
import { ApiKeysModule } from './api-keys/api-keys.module.js';
import { AuditModule } from './audit/audit.module.js';
import { FilesModule } from './files/files.module.js';
import { HealthModule } from './health/health.module.js';
import { ImportsModule } from './imports/imports.module.js';
import { JobsModule } from './jobs/jobs.module.js';
import { OutboxModule } from './outbox/outbox.module.js';
import { SystemBootstrapService } from './services/system-bootstrap.service.js';

@Module({
  imports: [HealthModule, FilesModule, AuditModule, ImportsModule, OutboxModule, JobsModule, ApiKeysModule],
  providers: [SystemBootstrapService],
  exports: [AuditModule, OutboxModule, FilesModule],
})
export class SystemModule implements OnModuleInit {
  constructor(private readonly bootstrap: SystemBootstrapService) {}

  async onModuleInit() {
    await this.bootstrap.applySchema();
  }
}
