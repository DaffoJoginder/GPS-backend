import { Body, Controller, Get, Patch, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { RequirePermissions } from '../../common/decorators/permissions.decorator.js';
import { TenantOnlyGuard } from '../../common/guards/tenant-only.guard.js';
import { TenantPermissions } from '../../common/constants/permissions.js';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.js';
import { UpdateOrganizationProfileDto } from './dto/update-organization-profile.dto.js';
import { OrganizationProfileService } from './services/organization-profile.service.js';

/** SCH-06 — org profile, branding and defaults. */
@UseGuards(TenantOnlyGuard)
@RequirePermissions(TenantPermissions.ORG_SETTINGS_MANAGE)
@Controller('organization')
export class OrganizationController {
  constructor(private readonly profile: OrganizationProfileService) {}

  @Get()
  get(@CurrentUser() actor: AuthenticatedUser) {
    return this.profile.get(actor);
  }

  @Patch()
  update(@Body() dto: UpdateOrganizationProfileDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.profile.update(dto, actor);
  }
}
