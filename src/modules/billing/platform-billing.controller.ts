import { Body, Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
import { RequirePermissions } from '../../common/decorators/permissions.decorator.js';
import { PlatformOnlyGuard } from '../../common/guards/platform-only.guard.js';
import { PlatformPermissions } from '../../common/constants/permissions.js';
import { ListInvoicesDto } from './dto/list-invoices.dto.js';
import { ListSubscriptionsDto } from './dto/list-subscriptions.dto.js';
import { PlatformBillingService } from './services/platform-billing.service.js';

@UseGuards(PlatformOnlyGuard)
@Controller('platform')
export class PlatformBillingController {
  constructor(private readonly billing: PlatformBillingService) {}

  @RequirePermissions(PlatformPermissions.BILLING_MANAGE)
  @Get('subscriptions')
  subscriptions(@Query() query: ListSubscriptionsDto) {
    return this.billing.listSubscriptions(query);
  }

  @RequirePermissions(PlatformPermissions.BILLING_MANAGE)
  @Get('billing/summary')
  summary() {
    return this.billing.summary();
  }

  @RequirePermissions(PlatformPermissions.BILLING_MANAGE)
  @Get('invoices')
  invoices(@Query() query: ListInvoicesDto) {
    return this.billing.listInvoices(query);
  }

  /** BIL-07 (P2) — GST invoice PDF generation. */
  @RequirePermissions(PlatformPermissions.BILLING_MANAGE)
  @Post('invoices')
  createInvoice(@Body() _body: unknown) {
    return this.billing.createInvoice();
  }
}
