import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { RequirePermissions } from '../../common/decorators/permissions.decorator.js';
import { TenantOnlyGuard } from '../../common/guards/tenant-only.guard.js';
import { TenantPermissions } from '../../common/constants/permissions.js';
import { CreateGeofenceDto } from './dto/create-geofence.dto.js';
import { GeofencesService } from './services/geofences.service.js';

/** TRN-10 (P2). */
@UseGuards(TenantOnlyGuard)
@Controller('geofences')
export class GeofencesController {
  constructor(private readonly geofences: GeofencesService) {}

  @RequirePermissions(TenantPermissions.ROUTE_VIEW)
  @Get()
  list() {
    return this.geofences.list();
  }

  @RequirePermissions(TenantPermissions.ROUTE_MANAGE)
  @Post()
  create(@Body() dto: CreateGeofenceDto) {
    return this.geofences.create(dto);
  }
}
