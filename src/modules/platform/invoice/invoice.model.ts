export const INVOICE_STATUSES = ["ISSUED", "PAID", "VOID"] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

export interface Invoice {
  id: string;
  organization_id: string;
  subscription_id: string | null;
  number: string;
  status: InvoiceStatus;
  currency: string;
  /** bigint: node-postgres returns text. */
  subtotal_minor: string | number;
  tax_minor: string | number;
  description: string | null;
  period_start: string | null;
  period_end: string | null;
  due_date: string;
  issued_at: Date;
  paid_at: Date | null;
  payment_reference: string | null;
  voided_at: Date | null;
  created_by: string | null;
}

/** An invoice as listed: with the organisation's name and whether it is overdue in its time zone. */
export interface InvoiceListRow extends Invoice {
  organization_name: string;
  overdue: boolean;
}

export interface InvoiceView {
  id: string;
  organizationId: string;
  organizationName: string;
  number: string;
  status: InvoiceStatus;
  overdue: boolean;
  currency: string;
  subtotalMinor: number;
  taxMinor: number;
  totalMinor: number;
  description: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  issuedAt: string;
  dueDate: string;
  paidAt: string | null;
  paymentReference: string | null;
}

export function toInvoiceView(row: InvoiceListRow): InvoiceView {
  const subtotal = Number(row.subtotal_minor);
  const tax = Number(row.tax_minor);
  return {
    id: row.id,
    organizationId: row.organization_id,
    organizationName: row.organization_name,
    number: row.number,
    status: row.status,
    overdue: row.overdue,
    currency: row.currency,
    subtotalMinor: subtotal,
    taxMinor: tax,
    totalMinor: subtotal + tax,
    description: row.description,
    periodStart: row.period_start,
    periodEnd: row.period_end,
    issuedAt: new Date(row.issued_at).toISOString(),
    dueDate: row.due_date,
    paidAt: row.paid_at ? new Date(row.paid_at).toISOString() : null,
    paymentReference: row.payment_reference,
  };
}
