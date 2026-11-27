import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { PaginationQueryDto } from '../../common/dto/pagination.dto.js';
import { RequirePermissions } from '../../common/decorators/permissions.decorator.js';
import { PlatformOnlyGuard } from '../../common/guards/platform-only.guard.js';
import { PlatformPermissions } from '../../common/constants/permissions.js';
import { CreatePlanDto } from './dto/create-plan.dto.js';
import { UpdatePlanDto } from './dto/update-plan.dto.js';
import { PlansService } from './services/plans.service.js';

@UseGuards(PlatformOnlyGuard)
@RequirePermissions(PlatformPermissions.PLAN_MANAGE)
@Controller('platform/plans')
export class PlansController {
  constructor(private readonly plans: PlansService) {}

  @Get()
  list(@Query() query: PaginationQueryDto) {
    return this.plans.list(query);
  }

  @Post()
  create(@Body() dto: CreatePlanDto) {
    return this.plans.create(dto);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() dto: UpdatePlanDto,
    @Query('override') override?: string,
  ) {
    return this.plans.update(id, dto, override === 'true');
  }
}
