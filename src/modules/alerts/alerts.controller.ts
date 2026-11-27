import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { RequirePermissions } from '../../common/decorators/permissions.decorator.js';
import { TenantOnlyGuard } from '../../common/guards/tenant-only.guard.js';
import { TenantPermissions } from '../../common/constants/permissions.js';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.js';
import { AcknowledgeAlertDto } from './dto/acknowledge-alert.dto.js';
import { ListAlertsDto } from './dto/list-alerts.dto.js';
import { RaiseSosDto } from './dto/raise-sos.dto.js';
import { AlertsService } from './services/alerts.service.js';

@UseGuards(TenantOnlyGuard)
@Controller('alerts')
export class AlertsController {
  constructor(private readonly alerts: AlertsService) {}

  @RequirePermissions(TenantPermissions.ALERT_VIEW)
  @Get()
  list(@Query() query: ListAlertsDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.alerts.list(query, actor);
  }

  @RequirePermissions(TenantPermissions.ALERT_RAISE_SOS)
  @Post('sos')
  raiseSos(@Body() dto: RaiseSosDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.alerts.raiseSos(dto, actor);
  }

  @RequirePermissions(TenantPermissions.ALERT_VIEW)
  @Get(':id')
  detail(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.alerts.detail(id, actor);
  }

  @RequirePermissions(TenantPermissions.ALERT_ACKNOWLEDGE)
  @Post(':id/acknowledge')
  acknowledge(
    @Param('id') id: string,
    @Body() dto: AcknowledgeAlertDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.alerts.acknowledge(id, dto, actor);
  }

  @RequirePermissions(TenantPermissions.ALERT_ACKNOWLEDGE)
  @Post(':id/resolve')
  resolve(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.alerts.resolve(id, actor);
  }
}
