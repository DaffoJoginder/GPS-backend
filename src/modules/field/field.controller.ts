import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { RequireModules } from '../../common/decorators/require-module.decorator.js';
import { RequirePermissions } from '../../common/decorators/permissions.decorator.js';
import { TenantOnlyGuard } from '../../common/guards/tenant-only.guard.js';
import { TenantPermissions } from '../../common/constants/permissions.js';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.js';
import { RaiseSosDto } from '../alerts/dto/raise-sos.dto.js';
import { BatchBoardingDto } from './dto/batch-boarding.dto.js';
import { FieldService } from './services/field.service.js';

@UseGuards(TenantOnlyGuard)
@Controller('field')
export class FieldController {
  constructor(private readonly field: FieldService) {}

  @RequirePermissions(TenantPermissions.TRIP_VIEW_OWN)
  @Get('trips/today')
  today(@CurrentUser() actor: AuthenticatedUser) {
    return this.field.today(actor);
  }

  @RequirePermissions(TenantPermissions.TRIP_VIEW_OWN)
  @Get('trips/:id')
  detail(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.field.detail(id, actor);
  }

  @RequirePermissions(TenantPermissions.TRIP_OPERATE)
  @Post('trips/:id/start')
  start(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.field.start(id, actor);
  }

  @RequirePermissions(TenantPermissions.TRIP_OPERATE)
  @Post('trips/:id/end')
  end(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.field.end(id, actor);
  }

  @RequireModules('passengers')
  @RequirePermissions(TenantPermissions.ATTENDANCE_MARK)
  @Post('trips/:id/boarding')
  boarding(@Param('id') id: string, @Body() dto: BatchBoardingDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.field.boardingMarks(id, dto.marks, actor);
  }

  @RequirePermissions(TenantPermissions.ALERT_RAISE_SOS)
  @Post('sos')
  sos(@Body() dto: RaiseSosDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.field.sos(dto, actor);
  }

  @RequirePermissions(TenantPermissions.ALERT_RAISE_SOS)
  @Post('trips/:id/delay')
  delay() {
    return this.field.incidents();
  }

  @RequirePermissions(TenantPermissions.ALERT_RAISE_SOS)
  @Post('trips/:id/incidents')
  incidents() {
    return this.field.incidentReport();
  }
}
