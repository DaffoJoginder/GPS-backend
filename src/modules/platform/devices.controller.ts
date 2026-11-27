import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { RequirePermissions } from '../../common/decorators/permissions.decorator.js';
import { PlatformOnlyGuard } from '../../common/guards/platform-only.guard.js';
import { PlatformPermissions } from '../../common/constants/permissions.js';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.js';
import { AllocateDevicesDto } from './dto/allocate-devices.dto.js';
import { CreateDeviceDto } from './dto/create-device.dto.js';
import { ListDevicesDto } from './dto/list-devices.dto.js';
import { DevicesService } from './services/devices.service.js';

@UseGuards(PlatformOnlyGuard)
@RequirePermissions(PlatformPermissions.DEVICE_MANAGE)
@Controller('platform/devices')
export class DevicesController {
  constructor(private readonly devices: DevicesService) {}

  @Get()
  list(@Query() query: ListDevicesDto) {
    return this.devices.list(query);
  }

  @Post()
  create(@Body() dto: CreateDeviceDto) {
    return this.devices.create(dto);
  }

  /** PLT-06 — bulk CSV: imei, sim_number, protocol, model. Reports per-row errors. */
  @Post('import')
  @UseInterceptors(FileInterceptor('file'))
  bulkImport(@UploadedFile() file?: Express.Multer.File) {
    if (!file) throw new BadRequestException('file is required');
    return this.devices.bulkImport(file.buffer.toString('utf-8'));
  }

  @Post('allocate')
  allocate(@Body() dto: AllocateDevicesDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.devices.allocate(dto, actor);
  }

  @Post(':id/deallocate')
  deallocate(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.devices.deallocate(id, actor);
  }
}
