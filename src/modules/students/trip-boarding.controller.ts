import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { RequireModules } from '../../common/decorators/require-module.decorator.js';
import { RequirePermissions } from '../../common/decorators/permissions.decorator.js';
import { TenantOnlyGuard } from '../../common/guards/tenant-only.guard.js';
import { TenantPermissions } from '../../common/constants/permissions.js';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.js';
import { MarkBoardingDto } from './dto/mark-boarding.dto.js';
import { BoardingService } from './services/boarding.service.js';

/** GET .../roster is trip.view / trip.view.own — OR-checked in the service, like trip detail. */
@UseGuards(TenantOnlyGuard)
@RequireModules('passengers')
@Controller('trips/:tripId')
export class TripBoardingController {
  constructor(private readonly boarding: BoardingService) {}

  @Get('roster')
  roster(@Param('tripId') tripId: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.boarding.roster(tripId, actor);
  }

  /** STU-08 (P2) */
  @RequirePermissions(TenantPermissions.ATTENDANCE_MARK)
  @Post('boarding')
  mark(
    @Param('tripId') tripId: string,
    @Body() dto: MarkBoardingDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.boarding.mark(tripId, dto, actor);
  }
}
