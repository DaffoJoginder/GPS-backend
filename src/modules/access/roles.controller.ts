import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { RequirePermissions } from '../../common/decorators/permissions.decorator.js';
import { TenantOnlyGuard } from '../../common/guards/tenant-only.guard.js';
import { TenantPermissions } from '../../common/constants/permissions.js';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.js';
import { CloneRoleDto } from './dto/clone-role.dto.js';
import { CreateRoleDto } from './dto/create-role.dto.js';
import { ListRolesDto } from './dto/list-roles.dto.js';
import { UpdateRoleDto } from './dto/update-role.dto.js';
import { RolesService } from './services/roles.service.js';

@UseGuards(TenantOnlyGuard)
@Controller('roles')
export class RolesController {
  constructor(private readonly roles: RolesService) {}

  @RequirePermissions(TenantPermissions.ROLE_VIEW)
  @Get()
  list(@Query() query: ListRolesDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.roles.list(query, actor);
  }

  @RequirePermissions(TenantPermissions.ROLE_MANAGE)
  @Post()
  create(@Body() dto: CreateRoleDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.roles.create(dto, actor);
  }

  @RequirePermissions(TenantPermissions.ROLE_MANAGE)
  @Post(':id/clone')
  clone(@Param('id') id: string, @Body() dto: CloneRoleDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.roles.clone(id, dto, actor);
  }

  @RequirePermissions(TenantPermissions.ROLE_VIEW)
  @Get(':id')
  detail(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.roles.detail(id, actor);
  }

  @RequirePermissions(TenantPermissions.ROLE_MANAGE)
  @Patch(':id')
  update(@Param('id') id: string, @Body() dto: UpdateRoleDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.roles.update(id, dto, actor);
  }

  @RequirePermissions(TenantPermissions.ROLE_MANAGE)
  @Delete(':id')
  remove(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.roles.remove(id, actor);
  }
}
