import { HttpError, toListResult } from "../../../core/http/index.js";
import type { TransactionRunner } from "../../../core/repository/index.js";
import { MessageKey } from "../../../i18n/message-keys.js";
import type { PlatformRepos } from "../platform.repos.js";
import {
  toInvoiceView,
  type InvoiceStatus,
  type InvoiceView,
} from "./invoice.model.js";
import type { CreateInvoiceBody } from "./invoice.validation.js";

/**
 * Platform finance: issue invoices and record them paid or void by hand.
 * There is no payment provider: checkout and webhooks are not implemented.
 */
export class InvoicesService {
  constructor(
    private readonly repos: PlatformRepos,
    private readonly transaction: TransactionRunner<PlatformRepos>,
  ) {}

  async list(
    filters: { status?: string[]; organizationId?: string },
    page: number,
    pageSize: number,
  ) {
    const { data, total } = await this.repos.invoices.listAll(
      {
        status: filters.status as InvoiceStatus[] | undefined,
        organizationId: filters.organizationId,
      },
      page,
      pageSize,
    );
    return toListResult(data.map(toInvoiceView), total, page, pageSize);
  }

  async get(id: string): Promise<InvoiceView> {
    const row = await this.repos.invoices.findAnyById(id);
    if (!row) throw new HttpError(404, MessageKey.BILLING_INVOICE_NOT_FOUND);
    return this.view(row.organization_id, row.id);
  }

  private async view(orgId: string, id: string): Promise<InvoiceView> {
    const row = await this.repos.invoices.view(orgId, id);
    if (!row) throw new HttpError(404, MessageKey.BILLING_INVOICE_NOT_FOUND);
    return toInvoiceView(row);
  }

  async issue(
    actorId: string,
    orgId: string,
    body: CreateInvoiceBody,
  ): Promise<InvoiceView> {
    const org = await this.repos.orgs.findById(orgId);
    if (!org) throw new HttpError(404, MessageKey.PLATFORM_ORG_NOT_FOUND);
    const subscription = await this.repos.subscriptions.current(org.id);
    const invoice = await this.transaction(async (repos) => {
      const row = await repos.invoices.issue(org.id, {
        subscription_id: subscription?.id ?? null,
        currency: body.currency,
        subtotal_minor: body.subtotalMinor,
        tax_minor: body.taxMinor,
        description: body.description || null,
        period_start: body.periodStart ?? null,
        period_end: body.periodEnd ?? null,
        due_date: body.dueDate,
        created_by: actorId,
      });
      await repos.auth.audit.record({
        orgId: org.id,
        actor: { type: "PLATFORM_USER", id: actorId },
        action: "INVOICE_ISSUED",
        entityType: "invoice",
        entityId: row.id,
        data: {
          number: row.number,
          totalMinor: body.subtotalMinor + body.taxMinor,
          currency: body.currency,
        },
      });
      return row;
    });
    return this.view(org.id, invoice.id);
  }

  async settle(
    actorId: string,
    id: string,
    to: "PAID" | "VOID",
    reference?: string,
  ): Promise<InvoiceView> {
    const current = await this.repos.invoices.findAnyById(id);
    if (!current) {
      throw new HttpError(404, MessageKey.BILLING_INVOICE_NOT_FOUND);
    }
    await this.transaction(async (repos) => {
      const row = await repos.invoices.settle(
        current.organization_id,
        id,
        to,
        reference || null,
      );
      if (!row) {
        throw new HttpError(409, MessageKey.BILLING_INVOICE_NOT_PAYABLE, {
          status: current.status,
        });
      }
      await repos.auth.audit.record({
        orgId: current.organization_id,
        actor: { type: "PLATFORM_USER", id: actorId },
        action: to === "PAID" ? "INVOICE_PAID" : "INVOICE_VOIDED",
        entityType: "invoice",
        entityId: id,
        data: { number: current.number, reference: reference || null },
      });
    });
    return this.view(current.organization_id, id);
  }
}
