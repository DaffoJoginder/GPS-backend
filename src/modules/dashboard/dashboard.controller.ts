import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { RequirePermissions } from '../../common/decorators/permissions.decorator.js';
import { TenantOnlyGuard } from '../../common/guards/tenant-only.guard.js';
import { TenantPermissions } from '../../common/constants/permissions.js';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.js';
import { DashboardSummaryQueryDto, DashboardTrendsQueryDto } from './dto/dashboard-query.dto.js';
import { DashboardService } from './services/dashboard.service.js';

@UseGuards(TenantOnlyGuard)
@RequirePermissions(TenantPermissions.REPORT_VIEW)
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get('summary')
  summary(@Query() query: DashboardSummaryQueryDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.dashboard.summary(query, actor);
  }

  @Get('trends')
  trends(@Query() query: DashboardTrendsQueryDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.dashboard.trends(query, actor);
  }
}
