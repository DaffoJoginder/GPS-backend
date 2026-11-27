import { Controller, Get, UseGuards } from '@nestjs/common';
import { RequirePermissions } from '../../common/decorators/permissions.decorator.js';
import { PlatformOnlyGuard } from '../../common/guards/platform-only.guard.js';
import { PlatformPermissions } from '../../common/constants/permissions.js';
import { PlatformDashboardService } from './services/platform-dashboard.service.js';

@UseGuards(PlatformOnlyGuard)
@Controller('platform/dashboard')
export class PlatformDashboardController {
  constructor(private readonly dashboard: PlatformDashboardService) {}

  @RequirePermissions(PlatformPermissions.DASHBOARD_VIEW)
  @Get()
  kpis() {
    return this.dashboard.kpis();
  }
}
