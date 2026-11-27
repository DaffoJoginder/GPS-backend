import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { RequirePermissions } from '../../common/decorators/permissions.decorator.js';
import { TenantOnlyGuard } from '../../common/guards/tenant-only.guard.js';
import { TenantPermissions } from '../../common/constants/permissions.js';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.js';
import { CancelTripDto } from './dto/cancel-trip.dto.js';
import { GenerateTripsDto } from './dto/generate-trips.dto.js';
import { ListTripsDto } from './dto/list-trips.dto.js';
import { ReassignTripDto } from './dto/reassign-trip.dto.js';
import { TrackTripPositionsDto } from './dto/track-positions.dto.js';
import { TripsService } from './services/trips.service.js';

@UseGuards(TenantOnlyGuard)
@Controller('trips')
export class TripsController {
  constructor(private readonly trips: TripsService) {}

  @RequirePermissions(TenantPermissions.TRIP_VIEW)
  @Get()
  list(@Query() query: ListTripsDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.trips.list(query, actor);
  }

  @RequirePermissions(TenantPermissions.ROUTE_MANAGE)
  @HttpCode(200)
  @Post('generate')
  generate(@Body() dto: GenerateTripsDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.trips.generate(dto, actor);
  }

  /** trip.view / trip.view.own is an OR — checked in the service once the trip loads. */
  @Get(':id')
  detail(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.trips.detail(id, actor);
  }

  @RequirePermissions(TenantPermissions.TRIP_OPERATE)
  @HttpCode(200)
  @Post(':id/start')
  start(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.trips.start(id, actor);
  }

  @RequirePermissions(TenantPermissions.TRIP_OPERATE)
  @HttpCode(200)
  @Post(':id/end')
  end(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.trips.end(id, actor);
  }

  @RequirePermissions(TenantPermissions.TRIP_OPERATE)
  @HttpCode(200)
  @Post(':id/cancel')
  cancel(@Param('id') id: string, @Body() dto: CancelTripDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.trips.cancel(id, dto, actor);
  }

  @RequirePermissions(TenantPermissions.TRIP_OPERATE)
  @HttpCode(200)
  @Post(':id/positions')
  positions(@Param('id') id: string, @Body() dto: TrackTripPositionsDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.trips.applyPositions(id, dto, actor);
  }

  @RequirePermissions(TenantPermissions.TRIP_OPERATE)
  @Patch(':id')
  reassign(@Param('id') id: string, @Body() dto: ReassignTripDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.trips.reassign(id, dto, actor);
  }
}
