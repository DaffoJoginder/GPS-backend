import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { RequirePermissions } from '../../common/decorators/permissions.decorator.js';
import { TenantOnlyGuard } from '../../common/guards/tenant-only.guard.js';
import { TenantPermissions } from '../../common/constants/permissions.js';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.js';
import { CreateStopDto } from './dto/create-stop.dto.js';
import { ListStopsDto } from './dto/list-stops.dto.js';
import { UpdateStopDto } from './dto/update-stop.dto.js';
import { StopsService } from './services/stops.service.js';

@UseGuards(TenantOnlyGuard)
@Controller('stops')
export class StopsController {
  constructor(private readonly stops: StopsService) {}

  @RequirePermissions(TenantPermissions.STOP_VIEW)
  @Get()
  list(@Query() query: ListStopsDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.stops.list(query, actor);
  }

  @RequirePermissions(TenantPermissions.STOP_MANAGE)
  @Post()
  create(@Body() dto: CreateStopDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.stops.create(dto, actor);
  }

  @RequirePermissions(TenantPermissions.STOP_VIEW)
  @Get(':id')
  detail(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.stops.detail(id, actor);
  }

  @RequirePermissions(TenantPermissions.STOP_MANAGE)
  @Patch(':id')
  update(@Param('id') id: string, @Body() dto: UpdateStopDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.stops.update(id, dto, actor);
  }

  @RequirePermissions(TenantPermissions.STOP_MANAGE)
  @Delete(':id')
  remove(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.stops.remove(id, actor);
  }
}
