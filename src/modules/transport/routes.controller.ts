import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { RequirePermissions } from '../../common/decorators/permissions.decorator.js';
import { TenantOnlyGuard } from '../../common/guards/tenant-only.guard.js';
import { TenantPermissions } from '../../common/constants/permissions.js';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.js';
import { CreateRouteDto } from './dto/create-route.dto.js';
import { ListRoutesDto } from './dto/list-routes.dto.js';
import { ReplaceRouteStopsDto } from './dto/replace-route-stops.dto.js';
import { UpdateRouteDto } from './dto/update-route.dto.js';
import { RoutesService } from './services/routes.service.js';

@UseGuards(TenantOnlyGuard)
@Controller('routes')
export class RoutesController {
  constructor(private readonly routes: RoutesService) {}

  @RequirePermissions(TenantPermissions.ROUTE_VIEW)
  @Get()
  list(@Query() query: ListRoutesDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.routes.list(query, actor);
  }

  @RequirePermissions(TenantPermissions.ROUTE_MANAGE)
  @Post()
  create(@Body() dto: CreateRouteDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.routes.create(dto, actor);
  }

  @RequirePermissions(TenantPermissions.ROUTE_VIEW)
  @Get(':id')
  detail(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.routes.detail(id, actor);
  }

  @RequirePermissions(TenantPermissions.ROUTE_MANAGE)
  @Patch(':id')
  update(@Param('id') id: string, @Body() dto: UpdateRouteDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.routes.update(id, dto, actor);
  }

  @RequirePermissions(TenantPermissions.ROUTE_MANAGE)
  @Delete(':id')
  remove(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.routes.remove(id, actor);
  }

  @RequirePermissions(TenantPermissions.ROUTE_MANAGE)
  @Put(':id/stops')
  replaceStops(@Param('id') id: string, @Body() dto: ReplaceRouteStopsDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.routes.replaceStops(id, dto, actor);
  }

  @RequirePermissions(TenantPermissions.ROUTE_VIEW)
  @Get(':id/students')
  students(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.routes.studentsOnRoute(id, actor);
  }

  @RequirePermissions(TenantPermissions.ROUTE_VIEW)
  @Get(':id/passengers')
  passengers(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.routes.studentsOnRoute(id, actor);
  }
}
