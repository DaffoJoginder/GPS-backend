import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { RequirePermissions } from '../../common/decorators/permissions.decorator.js';
import { PlatformOnlyGuard } from '../../common/guards/platform-only.guard.js';
import { PlatformPermissions } from '../../common/constants/permissions.js';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.js';
import { AssignSubscriptionDto } from './dto/assign-subscription.dto.js';
import { CreateOrganizationDto } from './dto/create-organization.dto.js';
import { ImpersonateDto } from './dto/impersonate.dto.js';
import { ListOrganizationsDto } from './dto/list-organizations.dto.js';
import { OrganizationStatusDto } from './dto/organization-status.dto.js';
import { UpdateOrganizationDto } from './dto/update-organization.dto.js';
import { OrganizationsService } from './services/organizations.service.js';

/**
 * The spec's endpoint table lists `platform.org.view / platform.org.manage` for the
 * GET routes, but the schema-alignment seed only defines `platform.org.manage` — so
 * every route here requires MANAGE until a dedicated VIEW code is added to the seed.
 */
@UseGuards(PlatformOnlyGuard)
@Controller('platform/organizations')
export class OrganizationsController {
  constructor(private readonly organizations: OrganizationsService) {}

  @RequirePermissions(PlatformPermissions.ORG_MANAGE)
  @Get()
  list(@Query() query: ListOrganizationsDto) {
    return this.organizations.list(query);
  }

  @RequirePermissions(PlatformPermissions.ORG_MANAGE)
  @Post()
  create(@Body() dto: CreateOrganizationDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.organizations.create(dto, actor);
  }

  @RequirePermissions(PlatformPermissions.ORG_MANAGE)
  @Get(':id')
  detail(@Param('id') id: string) {
    return this.organizations.detail(id);
  }

  @RequirePermissions(PlatformPermissions.ORG_MANAGE)
  @Patch(':id')
  update(@Param('id') id: string, @Body() dto: UpdateOrganizationDto) {
    return this.organizations.update(id, dto);
  }

  /** PLT-03 — activate / suspend / reactivate / cancel. */
  @RequirePermissions(PlatformPermissions.ORG_MANAGE)
  @Post(':id/status')
  changeStatus(
    @Param('id') id: string,
    @Body() dto: OrganizationStatusDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.organizations.changeStatus(id, dto, actor);
  }

  @RequirePermissions(PlatformPermissions.BILLING_MANAGE)
  @Post(':id/subscriptions')
  assignSubscription(@Param('id') id: string, @Body() dto: AssignSubscriptionDto) {
    return this.organizations.assignSubscription(id, dto);
  }

  /** PLT-11 (P2) */
  @RequirePermissions(PlatformPermissions.SUPPORT_IMPERSONATE)
  @Post(':id/impersonate')
  impersonate(
    @Param('id') id: string,
    @Body() dto: ImpersonateDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.organizations.impersonate(id, dto, actor);
  }
}
