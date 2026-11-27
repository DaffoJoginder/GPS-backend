import { Body, Controller, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { RequireModules } from '../../common/decorators/require-module.decorator.js';
import { RequirePermissions } from '../../common/decorators/permissions.decorator.js';
import { TenantOnlyGuard } from '../../common/guards/tenant-only.guard.js';
import { TenantPermissions } from '../../common/constants/permissions.js';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.js';
import { CreateLeaveDto } from '../students/dto/create-leave.dto.js';
import { UpdateParentProfileDto } from './dto/update-parent-profile.dto.js';
import { ParentService } from './services/parent.service.js';

@UseGuards(TenantOnlyGuard)
@RequireModules('passengers')
@Controller(['parent', 'rider'])
export class ParentController {
  constructor(private readonly parent: ParentService) {}

  @Get('profile')
  profile(@CurrentUser() actor: AuthenticatedUser) {
    return this.parent.profile(actor);
  }

  @Patch('profile')
  updateProfile(@Body() dto: UpdateParentProfileDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.parent.updateProfile(dto, actor);
  }

  @RequirePermissions(TenantPermissions.TRACKING_LIVE_OWN)
  @Get('children')
  children(@CurrentUser() actor: AuthenticatedUser) {
    return this.parent.children(actor);
  }

  @RequirePermissions(TenantPermissions.TRIP_VIEW_OWN)
  @Get('children/:studentId/trip')
  trip(@Param('studentId') studentId: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.parent.trip(studentId, actor);
  }

  @RequirePermissions(TenantPermissions.TRACKING_LIVE_OWN)
  @Get('children/:studentId/live')
  live(@Param('studentId') studentId: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.parent.live(studentId, actor);
  }

  @RequirePermissions(TenantPermissions.TRIP_VIEW_OWN)
  @Get('children/:studentId/history')
  history(@Param('studentId') studentId: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.parent.history(studentId, actor);
  }

  @RequirePermissions(TenantPermissions.TRIP_VIEW_OWN)
  @Post('children/:studentId/leaves')
  leave(
    @Param('studentId') studentId: string,
    @Body() dto: CreateLeaveDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.parent.createLeave(studentId, dto, actor);
  }
}
