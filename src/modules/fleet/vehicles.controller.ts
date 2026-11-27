import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { RequirePermissions } from '../../common/decorators/permissions.decorator.js';
import { TenantOnlyGuard } from '../../common/guards/tenant-only.guard.js';
import { TenantPermissions } from '../../common/constants/permissions.js';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.js';
import { CreateVehicleDocumentDto } from './dto/create-vehicle-document.dto.js';
import { CreateVehicleDto } from './dto/create-vehicle.dto.js';
import { InstallDeviceDto } from './dto/install-device.dto.js';
import { ListVehiclesDto } from './dto/list-vehicles.dto.js';
import { UpdateVehicleDto } from './dto/update-vehicle.dto.js';
import { TenantDevicesService } from './services/devices.service.js';
import { VehicleDocumentsService } from './services/vehicle-documents.service.js';
import { VehiclesService } from './services/vehicles.service.js';

@UseGuards(TenantOnlyGuard)
@Controller('vehicles')
export class VehiclesController {
  constructor(
    private readonly vehicles: VehiclesService,
    private readonly devices: TenantDevicesService,
    private readonly documents: VehicleDocumentsService,
  ) {}

  @RequirePermissions(TenantPermissions.VEHICLE_VIEW)
  @Get()
  list(@Query() query: ListVehiclesDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.vehicles.list(query, actor);
  }

  @RequirePermissions(TenantPermissions.VEHICLE_MANAGE)
  @Post()
  create(@Body() dto: CreateVehicleDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.vehicles.create(dto, actor);
  }

  @RequirePermissions(TenantPermissions.VEHICLE_VIEW)
  @Get(':id')
  detail(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.vehicles.detail(id, actor);
  }

  @RequirePermissions(TenantPermissions.VEHICLE_MANAGE)
  @Patch(':id')
  update(@Param('id') id: string, @Body() dto: UpdateVehicleDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.vehicles.update(id, dto, actor);
  }

  @RequirePermissions(TenantPermissions.VEHICLE_MANAGE)
  @Delete(':id')
  remove(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.vehicles.remove(id, actor);
  }

  /** FLT-04 */
  @RequirePermissions(TenantPermissions.DEVICE_ASSIGN)
  @HttpCode(200)
  @Post(':id/device')
  installDevice(@Param('id') id: string, @Body() dto: InstallDeviceDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.devices.install(id, dto, actor);
  }

  @RequirePermissions(TenantPermissions.DEVICE_ASSIGN)
  @Delete(':id/device')
  removeDevice(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.devices.remove(id, actor);
  }

  @RequirePermissions(TenantPermissions.DEVICE_VIEW)
  @Get(':id/device-history')
  deviceHistory(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.devices.history(id, actor);
  }

  /** FLT-08 (P2) */
  @RequirePermissions(TenantPermissions.VEHICLE_VIEW)
  @Get(':id/documents')
  listDocuments(@Param('id') id: string) {
    return this.documents.list(id);
  }

  @RequirePermissions(TenantPermissions.VEHICLE_MANAGE)
  @Post(':id/documents')
  addDocument(@Param('id') id: string, @Body() dto: CreateVehicleDocumentDto) {
    return this.documents.create(id, dto);
  }
}
