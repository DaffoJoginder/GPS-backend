import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { CommonErrorCodes } from '../../../common/constants/error-codes.js';
import { AppError } from '../../../common/errors/app.error.js';
import { paginate, parseSort } from '../../../common/dto/pagination.dto.js';
import { BILLING_STORE, type BillingStore } from '../persistence/billing.store.js';
import { BillingService } from './billing.service.js';
import type { ListInvoicesDto } from '../dto/list-invoices.dto.js';
import type { ListSubscriptionsDto } from '../dto/list-subscriptions.dto.js';

@Injectable()
export class PlatformBillingService {
  constructor(
    @Inject(BILLING_STORE) private readonly store: BillingStore,
    private readonly billing: BillingService,
  ) {}

  async listSubscriptions(query: ListSubscriptionsDto) {
    const { field, direction } = parseSort(query.sort, ['createdAt', 'endDate', 'status'], 'createdAt');
    const { rows, total } = await this.store.listSubscriptions({
      status: query.status,
      field,
      direction,
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    });

    const today = new Date().toISOString().slice(0, 10);
    const data = await Promise.all(
      rows.map(async (row) => {
        const usage = await this.billing.usageCounts(row.organizationId);
        const daysRemaining =
          row.endDate != null ? Math.ceil((Date.parse(`${row.endDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000) : null;
        return {
          id: row.id,
          organizationId: row.organizationId,
          organizationName: row.organizationName,
          organizationStatus: row.organizationStatus,
          planName: row.planName,
          planId: row.planId,
          status: row.status,
          kind: row.kind,
          cycle: row.cycle,
          startDate: row.startDate,
          endDate: row.endDate,
          graceEndsAt: row.graceEndsAt,
          daysRemaining,
          expiringSoon: daysRemaining !== null && daysRemaining >= 0 && daysRemaining <= 30,
          pastDue: row.status === 'PAST_DUE',
          usage,
        };
      }),
    );

    const filtered = query.expiring === 'true' ? data.filter((row) => row.expiringSoon) : data;
    return paginate(filtered, query.expiring === 'true' ? filtered.length : total, query);
  }

  async summary() {
    const [current, invoices] = await Promise.all([
      this.store.listCurrentAndSuspendedSubscriptions(),
      this.store.listInvoiceTotals(),
    ]);
    const today = new Date().toISOString().slice(0, 10);
    const expiringSoon = current.filter((row) => {
      if (!row.endDate) return false;
      const days = Math.ceil((Date.parse(`${row.endDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
      return days >= 0 && days <= 30;
    }).length;

    return {
      subscriptions: {
        trial: current.filter((row) => row.status === 'TRIAL').length,
        active: current.filter((row) => row.status === 'ACTIVE').length,
        grace: current.filter((row) => row.status === 'GRACE').length,
        pastDue: current.filter((row) => row.status === 'PAST_DUE').length,
        suspended: current.filter((row) => row.status === 'SUSPENDED' || row.organizationStatus === 'SUSPENDED').length,
        expiringSoon,
      },
      revenue: {
        paidInvoiceCount: invoices.filter((row) => row.status === 'PAID').length,
        paidPaise: invoices.filter((row) => row.status === 'PAID').reduce((sum, row) => sum + row.amountPaise, 0),
        issuedPaise: invoices.filter((row) => row.status === 'ISSUED').reduce((sum, row) => sum + row.amountPaise, 0),
        currency: 'INR',
        note: 'Online collections (Razorpay / Stripe) land in P2. Manual assignments issue ₹0 invoices.',
      },
    };
  }

  async listInvoices(query: ListInvoicesDto) {
    const { rows, total } = await this.store.listInvoicesPage(
      (query.page - 1) * query.limit,
      query.limit,
    );
    const orgIds = [...new Set(rows.map((row) => row.organizationId))];
    const orgs = await this.store.findOrgNames(orgIds);
    const names = new Map(orgs.map((org) => [org.id, org.name]));
    return paginate(
      rows.map((row) => this.billing.toInvoicePublic(row, names.get(row.organizationId))),
      total,
      query,
    );
  }

  createInvoice(): never {
    throw new AppError(
      CommonErrorCodes.NOT_IMPLEMENTED,
      'GST invoice PDFs are not generated yet.',
      HttpStatus.NOT_IMPLEMENTED,
    );
  }
}
