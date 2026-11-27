import { Body, Controller, Get, Param, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { RequirePermissions } from '../../common/decorators/permissions.decorator.js';
import { TenantOnlyGuard } from '../../common/guards/tenant-only.guard.js';
import { TenantPermissions } from '../../common/constants/permissions.js';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.js';
import { AssignVehicleStaffDto } from './dto/assign-staff.dto.js';
import { CreateStaffDto } from './dto/create-staff.dto.js';
import { ListStaffDto } from './dto/list-staff.dto.js';
import { UpdateStaffDto } from './dto/update-staff.dto.js';
import { StaffService } from './services/staff.service.js';

@UseGuards(TenantOnlyGuard)
@Controller('staff')
export class StaffController {
  constructor(private readonly staff: StaffService) {}

  @RequirePermissions(TenantPermissions.STAFF_VIEW)
  @Get()
  list(@Query() query: ListStaffDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.staff.list(query, actor);
  }

  @RequirePermissions(TenantPermissions.STAFF_MANAGE)
  @Post()
  create(@Body() dto: CreateStaffDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.staff.create(dto, actor);
  }

  @RequirePermissions(TenantPermissions.STAFF_VIEW)
  @Get(':userId')
  detail(@Param('userId') userId: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.staff.detail(userId, actor);
  }

  @RequirePermissions(TenantPermissions.STAFF_MANAGE)
  @Patch(':userId')
  update(@Param('userId') userId: string, @Body() dto: UpdateStaffDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.staff.update(userId, dto, actor);
  }
}

/** GET/PUT /vehicles/:id/staff lives on VehiclesController's route prefix but is its own
 * controller class so StaffService stays the single owner of assignment logic. */
@UseGuards(TenantOnlyGuard)
@Controller('vehicles/:id/staff')
export class VehicleStaffController {
  constructor(private readonly staff: StaffService) {}

  @RequirePermissions(TenantPermissions.STAFF_VIEW)
  @Get()
  list(@Param('id') vehicleId: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.staff.getVehicleAssignments(vehicleId, actor);
  }

  @RequirePermissions(TenantPermissions.STAFF_MANAGE)
  @Put()
  replace(@Param('id') vehicleId: string, @Body() dto: AssignVehicleStaffDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.staff.replaceVehicleAssignments(vehicleId, dto, actor);
  }
}
