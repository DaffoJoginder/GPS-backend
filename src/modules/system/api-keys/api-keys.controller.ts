import { Controller, Get, HttpStatus, Post, UseGuards } from '@nestjs/common';
import { RequirePermissions } from '../../../common/decorators/permissions.decorator.js';
import { TenantOnlyGuard } from '../../../common/guards/tenant-only.guard.js';
import { TenantPermissions } from '../../../common/constants/permissions.js';
import { CommonErrorCodes } from '../../../common/constants/error-codes.js';
import { AppError } from '../../../common/errors/app.error.js';

/** 16.6 (P3) — hashed API keys and HMAC webhooks. */
@UseGuards(TenantOnlyGuard)
@RequirePermissions(TenantPermissions.ORG_SETTINGS_MANAGE)
@Controller()
export class ApiKeysController {
  @Get('api-keys')
  list() {
    return this.notReady();
  }

  @Post('api-keys')
  create() {
    return this.notReady();
  }

  @Get('webhooks/endpoints')
  webhooks() {
    return this.notReady();
  }

  private notReady(): never {
    throw new AppError(CommonErrorCodes.NOT_IMPLEMENTED, 'API keys and outbound webhooks are scheduled for P3.', HttpStatus.NOT_IMPLEMENTED);
  }
}
