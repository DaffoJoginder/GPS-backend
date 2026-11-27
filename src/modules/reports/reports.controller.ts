import { Body, Controller, Get, Param, Post, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { Public } from '../../common/decorators/public.decorator.js';
import { RequirePermissions } from '../../common/decorators/permissions.decorator.js';
import { TenantOnlyGuard } from '../../common/guards/tenant-only.guard.js';
import { TenantPermissions } from '../../common/constants/permissions.js';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.js';
import { ExportReportDto } from './dto/export-report.dto.js';
import { ListReportDto } from './dto/list-report.dto.js';
import { ReportExportService } from './services/report-export.service.js';
import { ReportsService } from './services/reports.service.js';

@Controller('reports')
export class ReportsController {
  constructor(
    private readonly reports: ReportsService,
    private readonly exports: ReportExportService,
  ) {}

  @UseGuards(TenantOnlyGuard)
  @RequirePermissions(TenantPermissions.REPORT_VIEW)
  @Get()
  catalogue() {
    return this.reports.catalogue();
  }

  @UseGuards(TenantOnlyGuard)
  @RequirePermissions(TenantPermissions.REPORT_EXPORT)
  @Get('exports')
  exportHistory(@CurrentUser() actor: AuthenticatedUser) {
    return this.exports.list(actor);
  }

  @UseGuards(TenantOnlyGuard)
  @RequirePermissions(TenantPermissions.REPORT_EXPORT)
  @Get('exports/:id')
  exportStatus(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.exports.status(id, actor);
  }

  @Public()
  @Get('exports/:id/download')
  download(@Param('id') id: string, @Query('token') token: string, @Res() res: Response) {
    return this.exports.download(id, token, res);
  }

  @UseGuards(TenantOnlyGuard)
  @RequirePermissions(TenantPermissions.REPORT_VIEW)
  @Get(':reportCode')
  query(
    @Param('reportCode') reportCode: string,
    @Query() query: ListReportDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.reports.query(reportCode, query, actor);
  }

  @UseGuards(TenantOnlyGuard)
  @RequirePermissions(TenantPermissions.REPORT_EXPORT)
  @Post(':reportCode/export')
  export(
    @Param('reportCode') reportCode: string,
    @Body() dto: ExportReportDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.exports.start(reportCode, dto, actor);
  }
}
