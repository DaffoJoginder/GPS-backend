import { Controller, Get, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { TenantOnlyGuard } from '../../common/guards/tenant-only.guard.js';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.js';

/** GET /me/permissions — any authenticated tenant user, no specific permission required. */
@UseGuards(TenantOnlyGuard)
@Controller('me')
export class MeController {
  @Get('permissions')
  effectivePermissions(@CurrentUser() user: AuthenticatedUser) {
    return {
      permissions: user.permissions,
      scope: user.scope,
      schoolIds: user.schoolIds,
    };
  }
}
