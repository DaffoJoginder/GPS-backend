import { Body, Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { RequirePermissions } from '../../common/decorators/permissions.decorator.js';
import { TenantOnlyGuard } from '../../common/guards/tenant-only.guard.js';
import { TenantPermissions } from '../../common/constants/permissions.js';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.js';
import { ChangePlanDto } from './dto/change-plan.dto.js';
import { CheckoutDto } from './dto/checkout.dto.js';
import { ListInvoicesDto } from './dto/list-invoices.dto.js';
import { BillingService } from './services/billing.service.js';

@UseGuards(TenantOnlyGuard)
@RequirePermissions(TenantPermissions.ORG_SETTINGS_MANAGE)
@Controller('billing')
export class BillingController {
  constructor(private readonly billing: BillingService) {}

  @Get('subscription')
  subscription(@CurrentUser() actor: AuthenticatedUser) {
    return this.billing.current(actor);
  }

  @Get('usage')
  usage(@CurrentUser() actor: AuthenticatedUser) {
    return this.billing.usage(actor);
  }

  @Get('invoices')
  invoices(@Query() query: ListInvoicesDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.billing.listInvoices(query, actor);
  }

  /** BIL-06 (P2) */
  @Post('checkout')
  checkout(@Body() _dto: CheckoutDto) {
    return this.billing.checkout();
  }

  /** BIL-08 (P2) */
  @Post('change-plan')
  changePlan(@Body() _dto: ChangePlanDto) {
    return this.billing.changePlan();
  }
}
