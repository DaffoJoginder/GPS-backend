import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { RequirePermissions } from '../../common/decorators/permissions.decorator.js';
import { TenantOnlyGuard } from '../../common/guards/tenant-only.guard.js';
import { TenantPermissions } from '../../common/constants/permissions.js';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.js';
import { CreateHolidayDto } from './dto/create-holiday.dto.js';
import { CreateSchoolDto } from './dto/create-school.dto.js';
import { ListSchoolsDto } from './dto/list-schools.dto.js';
import { SchoolStatusDto } from './dto/school-status.dto.js';
import { UpdateSchoolDto } from './dto/update-school.dto.js';
import { SchoolsService } from './services/schools.service.js';

@UseGuards(TenantOnlyGuard)
@Controller(['schools', 'sites'])
export class SchoolsController {
  constructor(private readonly schools: SchoolsService) {}

  @RequirePermissions(TenantPermissions.SCHOOL_VIEW)
  @Get()
  list(@Query() query: ListSchoolsDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.schools.list(query, actor);
  }

  @RequirePermissions(TenantPermissions.SCHOOL_MANAGE)
  @Post()
  create(@Body() dto: CreateSchoolDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.schools.create(dto, actor);
  }

  @RequirePermissions(TenantPermissions.SCHOOL_VIEW)
  @Get('geocode')
  geocode(@Query('q') q: string) {
    return this.schools.geocode(q ?? '');
  }

  @RequirePermissions(TenantPermissions.SCHOOL_VIEW)
  @Get(':id')
  detail(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.schools.detail(id, actor);
  }

  @RequirePermissions(TenantPermissions.SCHOOL_MANAGE)
  @Patch(':id')
  update(@Param('id') id: string, @Body() dto: UpdateSchoolDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.schools.update(id, dto, actor);
  }

  @RequirePermissions(TenantPermissions.SCHOOL_MANAGE)
  @Delete(':id')
  remove(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.schools.remove(id, actor);
  }

  @RequirePermissions(TenantPermissions.SCHOOL_MANAGE)
  @Post(':id/status')
  changeStatus(@Param('id') id: string, @Body() dto: SchoolStatusDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.schools.changeStatus(id, dto, actor);
  }

  /** SCH-07 (P2) */
  @RequirePermissions(TenantPermissions.SCHOOL_VIEW)
  @Get(':id/holidays')
  listHolidays(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.schools.listHolidays(id, actor);
  }

  @RequirePermissions(TenantPermissions.SCHOOL_MANAGE)
  @Post(':id/holidays')
  addHoliday(@Param('id') id: string, @Body() dto: CreateHolidayDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.schools.addHoliday(id, dto, actor);
  }

  @RequirePermissions(TenantPermissions.SCHOOL_MANAGE)
  @Delete(':id/holidays/:holidayId')
  removeHoliday(
    @Param('id') id: string,
    @Param('holidayId') holidayId: string,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.schools.removeHoliday(id, holidayId, actor);
  }
}
