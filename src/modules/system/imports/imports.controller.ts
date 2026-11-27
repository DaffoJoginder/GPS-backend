import { Controller, Get, Header, Param, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { CurrentUser } from '../../../common/decorators/current-user.decorator.js';
import { RequirePermissions } from '../../../common/decorators/permissions.decorator.js';
import { TenantOnlyGuard } from '../../../common/guards/tenant-only.guard.js';
import { TenantPermissions } from '../../../common/constants/permissions.js';
import type { AuthenticatedUser } from '../../../common/types/authenticated-user.js';
import { ListImportJobsDto } from './dto/list-import-jobs.dto.js';
import { ImportJobsService } from './services/import-jobs.service.js';

@Controller()
export class ImportsController {
  constructor(private readonly imports: ImportJobsService) {}

  @UseGuards(TenantOnlyGuard)
  @RequirePermissions(TenantPermissions.STUDENT_IMPORT)
  @Get('import-jobs')
  list(@Query() query: ListImportJobsDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.imports.list(query, actor);
  }

  @UseGuards(TenantOnlyGuard)
  @RequirePermissions(TenantPermissions.STUDENT_IMPORT)
  @Get('import-templates/:type')
  @Header('Content-Type', 'text/csv')
  template(@Param('type') type: string, @Res() res: Response) {
    const file = this.imports.template(type);
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
    res.send(file.csv);
  }
}
