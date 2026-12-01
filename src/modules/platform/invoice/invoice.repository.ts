import type { Knex } from "knex";
import { Tables } from "../../../core/db/index.js";
import { TenantRepository } from "../../../core/repository/index.js";
import type {
  Invoice,
  InvoiceListRow,
  InvoiceStatus,
} from "./invoice.model.js";

export interface InvoiceFilters {
  status?: InvoiceStatus[];
}

export interface NewInvoice {
  subscription_id: string | null;
  currency: string;
  subtotal_minor: number;
  tax_minor: number;
  description: string | null;
  period_start: string | null;
  period_end: string | null;
  due_date: string;
  created_by: string | null;
}

const T = Tables.INVOICES;

/**
 * Invoices are tenant rows. The tenant billing screen reads its own
 * organisation's; platform finance lists across organisations only through
 * the explicitly named `listAll` / `findAnyById`.
 */
export class InvoicesRepository extends TenantRepository<Invoice> {
  constructor(db: Knex) {
    super(db, Tables.INVOICES);
  }

  private listQuery(base: Knex.QueryBuilder): Knex.QueryBuilder {
    return base
      .join(`${Tables.ORGANIZATIONS} as o`, "o.id", `${T}.organization_id`)
      .select(
        `${T}.*`,
        "o.name as organization_name",
        this.db.raw(
          `(${T}.status = 'ISSUED' AND ${T}.due_date < (now() AT TIME ZONE o.timezone)::date) AS overdue`,
        ),
      );
  }

  private async page(
    base: Knex.QueryBuilder,
    filters: InvoiceFilters,
    page: number,
    pageSize: number,
  ): Promise<{ data: InvoiceListRow[]; total: number }> {
    if (filters.status?.length) base.whereIn(`${T}.status`, filters.status);
    const [{ count }] = (await base.clone().count({ count: "*" })) as {
      count: string;
    }[];
    const data = (await this.listQuery(base)
      .orderBy([
        { column: `${T}.issued_at`, order: "desc" },
        { column: `${T}.id`, order: "desc" },
      ])
      .limit(pageSize)
      .offset((page - 1) * pageSize)) as InvoiceListRow[];
    return { data, total: Number(count) };
  }

  async list(
    orgId: string,
    filters: InvoiceFilters,
    page: number,
    pageSize: number,
  ) {
    return this.page(this.scoped(orgId), filters, page, pageSize);
  }

  async view(orgId: string, id: string): Promise<InvoiceListRow | undefined> {
    return (await this.listQuery(this.scoped(orgId))
      .where(`${T}.id`, id)
      .first()) as InvoiceListRow | undefined;
  }

  /** Platform finance: every organisation (optionally one). */
  async listAll(
    filters: InvoiceFilters & { organizationId?: string },
    page: number,
    pageSize: number,
  ) {
    const base = this.db(T);
    if (filters.organizationId) {
      base.where(`${T}.organization_id`, filters.organizationId);
    }
    return this.page(base, filters, page, pageSize);
  }

  /** Platform finance: an invoice of any organisation. */
  async findAnyById(id: string): Promise<Invoice | undefined> {
    return (await this.db(T).where({ id }).first()) as Invoice | undefined;
  }

  /** Inserts with the next number from the sequence (INV-<year>-000001). */
  async issue(orgId: string, row: NewInvoice): Promise<Invoice> {
    return this.insert(orgId, {
      ...row,
      number: this.db.raw(
        "'INV-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('invoice_number_seq')::text, 6, '0')",
      ) as unknown as string,
      status: "ISSUED",
      issued_at: new Date(),
      paid_at: null,
      payment_reference: null,
      voided_at: null,
    });
  }

  /** ISSUED → PAID or VOID, conditionally (two clicks can't both win). */
  async settle(
    orgId: string,
    id: string,
    to: "PAID" | "VOID",
    reference: string | null,
  ): Promise<Invoice | undefined> {
    const [row] = (await this.scoped(orgId)
      .where({ id, status: "ISSUED" })
      .update(
        to === "PAID"
          ? {
              status: "PAID",
              paid_at: this.db.fn.now(),
              payment_reference: reference,
            }
          : { status: "VOID", voided_at: this.db.fn.now() },
      )
      .returning("*")) as Invoice[];
    return row;
  }

  /** Any unpaid invoice past its due date (billing banner). */
  async hasOverdue(orgId: string): Promise<boolean> {
    const row = await this.scoped(orgId)
      .join(`${Tables.ORGANIZATIONS} as o`, "o.id", `${T}.organization_id`)
      .where(`${T}.status`, "ISSUED")
      .whereRaw(`${T}.due_date < (now() AT TIME ZONE o.timezone)::date`)
      .first(`${T}.id`);
    return Boolean(row);
  }
}
