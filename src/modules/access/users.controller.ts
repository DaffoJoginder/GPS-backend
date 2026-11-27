import { Body, Controller, Get, Param, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { RequirePermissions } from '../../common/decorators/permissions.decorator.js';
import { TenantOnlyGuard } from '../../common/guards/tenant-only.guard.js';
import { TenantPermissions } from '../../common/constants/permissions.js';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.js';
import { InviteUserDto } from './dto/invite-user.dto.js';
import { ListUsersDto } from './dto/list-users.dto.js';
import { ReplaceUserRolesDto } from './dto/replace-user-roles.dto.js';
import { UpdateUserDto } from './dto/update-user.dto.js';
import { UserStatusDto } from './dto/user-status.dto.js';
import { UsersService } from './services/users.service.js';

@UseGuards(TenantOnlyGuard)
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @RequirePermissions(TenantPermissions.USER_VIEW)
  @Get()
  list(@Query() query: ListUsersDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.users.list(query, actor);
  }

  @RequirePermissions(TenantPermissions.USER_MANAGE)
  @Post()
  create(@Body() dto: InviteUserDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.users.create(dto, actor);
  }

  @RequirePermissions(TenantPermissions.USER_VIEW)
  @Get(':id')
  detail(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.users.detail(id, actor);
  }

  @RequirePermissions(TenantPermissions.USER_MANAGE)
  @Patch(':id')
  update(@Param('id') id: string, @Body() dto: UpdateUserDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.users.update(id, dto, actor);
  }

  @RequirePermissions(TenantPermissions.USER_MANAGE)
  @Post(':id/status')
  changeStatus(@Param('id') id: string, @Body() dto: UserStatusDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.users.changeStatus(id, dto, actor);
  }

  @RequirePermissions(TenantPermissions.USER_MANAGE)
  @Post(':id/resend-invite')
  resendInvite(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.users.resendInvite(id, actor);
  }

  @RequirePermissions(TenantPermissions.USER_MANAGE)
  @Put(':id/roles')
  replaceRoles(
    @Param('id') id: string,
    @Body() dto: ReplaceUserRolesDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.users.replaceRoles(id, dto, actor);
  }
}
