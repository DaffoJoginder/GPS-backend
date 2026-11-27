import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../../common/decorators/current-user.decorator.js';
import { RequirePermissions } from '../../../common/decorators/permissions.decorator.js';
import { TenantOnlyGuard } from '../../../common/guards/tenant-only.guard.js';
import { PlatformOnlyGuard } from '../../../common/guards/platform-only.guard.js';
import { PlatformPermissions, TenantPermissions } from '../../../common/constants/permissions.js';
import type { AuthenticatedUser } from '../../../common/types/authenticated-user.js';
import { ListAuditLogsDto } from './dto/list-audit-logs.dto.js';
import { AuditLogService } from './services/audit-log.service.js';

@Controller()
export class AuditLogsController {
  constructor(private readonly audit: AuditLogService) {}

  @UseGuards(TenantOnlyGuard)
  @RequirePermissions(TenantPermissions.AUDIT_VIEW)
  @Get('audit-logs')
  tenant(@Query() query: ListAuditLogsDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.audit.list(query, actor);
  }

  @UseGuards(PlatformOnlyGuard)
  @RequirePermissions(PlatformPermissions.DASHBOARD_VIEW)
  @Get('platform/audit-logs')
  platform(@Query() query: ListAuditLogsDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.audit.list(query, actor);
  }
}
