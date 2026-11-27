import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { RequirePermissions } from '../../common/decorators/permissions.decorator.js';
import { TenantOnlyGuard } from '../../common/guards/tenant-only.guard.js';
import { TenantPermissions } from '../../common/constants/permissions.js';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.js';
import { DistanceQueryDto } from './dto/distance-query.dto.js';
import { HistoryQueryDto } from './dto/history-query.dto.js';
import { TrackingService } from './services/tracking.service.js';

@UseGuards(TenantOnlyGuard)
@Controller('tracking')
export class TrackingController {
  constructor(private readonly tracking: TrackingService) {}

  /** TEL-08 — initial map load. tracking.live OR tracking.live.own (checked in service). */
  @Get('live')
  live(@CurrentUser() actor: AuthenticatedUser) {
    return this.tracking.live(actor);
  }

  /** tracking.live / tracking.live.own — OR, same pattern as trips's trip.view.own. */
  @Get('vehicles/:id/live')
  vehicleLive(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.tracking.vehicleLive(id, actor);
  }

  @RequirePermissions(TenantPermissions.TRACKING_HISTORY)
  @Get('vehicles/:id/history')
  vehicleHistory(
    @Param('id') id: string,
    @Query() query: HistoryQueryDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.tracking.vehicleHistory(id, query, actor);
  }

  /** tracking.history / trip.view.own — OR, checked once the trip loads. */
  @Get('trips/:id/path')
  tripPath(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.tracking.tripPath(id, actor);
  }

  @RequirePermissions(TenantPermissions.TRACKING_HISTORY)
  @Get('vehicles/:id/distance')
  vehicleDistance(
    @Param('id') id: string,
    @Query() query: DistanceQueryDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.tracking.vehicleDistance(id, query, actor);
  }
}
