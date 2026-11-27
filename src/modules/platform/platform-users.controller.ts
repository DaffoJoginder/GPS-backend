import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { RequirePermissions } from '../../common/decorators/permissions.decorator.js';
import { PlatformOnlyGuard } from '../../common/guards/platform-only.guard.js';
import { PlatformPermissions } from '../../common/constants/permissions.js';
import { CreatePlatformUserDto } from './dto/create-platform-user.dto.js';
import { ListPlatformUsersDto } from './dto/list-platform-users.dto.js';
import { UpdatePlatformUserDto } from './dto/update-platform-user.dto.js';
import { PlatformUsersService } from './services/platform-users.service.js';

@UseGuards(PlatformOnlyGuard)
@RequirePermissions(PlatformPermissions.USER_MANAGE)
@Controller('platform/users')
export class PlatformUsersController {
  constructor(private readonly users: PlatformUsersService) {}

  @Get()
  list(@Query() query: ListPlatformUsersDto) {
    return this.users.list(query);
  }

  @Post()
  create(@Body() dto: CreatePlatformUserDto) {
    return this.users.create(dto);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() dto: UpdatePlatformUserDto) {
    return this.users.update(id, dto);
  }
}
