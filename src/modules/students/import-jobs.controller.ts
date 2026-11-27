import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { RequirePermissions } from '../../common/decorators/permissions.decorator.js';
import { TenantOnlyGuard } from '../../common/guards/tenant-only.guard.js';
import { TenantPermissions } from '../../common/constants/permissions.js';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.js';
import { StudentImportService } from './services/student-import.service.js';

@UseGuards(TenantOnlyGuard)
@Controller('import-jobs')
export class ImportJobsController {
  constructor(private readonly imports: StudentImportService) {}

  @RequirePermissions(TenantPermissions.STUDENT_IMPORT)
  @Get(':id')
  status(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.imports.jobStatus(id, actor);
  }
}
