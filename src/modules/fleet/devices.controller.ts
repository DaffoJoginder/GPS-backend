import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { RequirePermissions } from '../../common/decorators/permissions.decorator.js';
import { TenantOnlyGuard } from '../../common/guards/tenant-only.guard.js';
import { TenantPermissions } from '../../common/constants/permissions.js';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.js';
import { ListTenantDevicesDto } from './dto/list-devices.dto.js';
import { TenantDevicesService } from './services/devices.service.js';

/** FLT-03 — tenant devices + online status. */
@UseGuards(TenantOnlyGuard)
@Controller('devices')
export class DevicesController {
  constructor(private readonly devices: TenantDevicesService) {}

  @RequirePermissions(TenantPermissions.DEVICE_VIEW)
  @Get()
  list(@Query() query: ListTenantDevicesDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.devices.list(query, actor);
  }
}
