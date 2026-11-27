import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { RequirePermissions } from '../../common/decorators/permissions.decorator.js';
import { TenantOnlyGuard } from '../../common/guards/tenant-only.guard.js';
import { TenantPermissions } from '../../common/constants/permissions.js';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.js';
import { ListPermissionsDto } from './dto/list-permissions.dto.js';
import { PermissionsService } from './services/permissions.service.js';

@UseGuards(TenantOnlyGuard)
@Controller('permissions')
export class PermissionsController {
  constructor(private readonly permissions: PermissionsService) {}

  @RequirePermissions(TenantPermissions.ROLE_VIEW)
  @Get()
  catalogue(@Query() query: ListPermissionsDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.permissions.catalogue(query, actor);
  }
}
