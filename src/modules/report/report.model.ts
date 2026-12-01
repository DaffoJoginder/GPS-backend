import type { ReportCode } from "./report.catalogue.js";

/** Validated report parameters (also stored on export jobs). */
export interface ReportParams {
  from?: string;
  to?: string;
  siteId?: string;
  routeId?: string;
  vehicleId?: string;
  type?: string;
  status?: string;
}

/** Everything a report query needs, resolved from the actor and the parameters. */
export interface ReportContext {
  orgId: string;
  /** null = every site; otherwise only rows of these sites. */
  sites: string[] | null;
  params: ReportParams;
  /** Range bounds as instants in the organisation's time zone: [fromAt, toAt). */
  fromAt: Date | null;
  toAt: Date | null;
  now: Date;
  offlineSeconds: number;
}

export type ExportStatus =
  "QUEUED" | "RUNNING" | "COMPLETED" | "FAILED" | "EXPIRED";

export interface ExportJob {
  id: string;
  organization_id: string;
  user_id: string;
  report_code: ReportCode;
  format: "csv";
  params: ReportParams;
  site_ids: string[] | null;
  status: ExportStatus;
  attempts: number;
  locked_until: Date | null;
  row_count: number | null;
  /** bigint: text from node-postgres. */
  size_bytes: string | number | null;
  storage_key: string | null;
  error_key: string | null;
  download_token_hash: string | null;
  download_token_expires_at: Date | null;
  created_at: Date;
  started_at: Date | null;
  completed_at: Date | null;
  expires_at: Date | null;
}

export interface ExportJobView {
  id: string;
  reportCode: ReportCode;
  format: "csv";
  status: ExportStatus;
  params: ReportParams;
  rowCount: number | null;
  sizeBytes: number | null;
  errorKey: string | null;
  createdAt: string;
  completedAt: string | null;
  expiresAt: string | null;
}

const iso = (d: Date | null) => (d ? new Date(d).toISOString() : null);

export function toExportJobView(job: ExportJob): ExportJobView {
  return {
    id: job.id,
    reportCode: job.report_code,
    format: job.format,
    status: job.status,
    params: job.params,
    rowCount: job.row_count,
    sizeBytes: job.size_bytes === null ? null : Number(job.size_bytes),
    errorKey: job.error_key,
    createdAt: iso(job.created_at)!,
    completedAt: iso(job.completed_at),
    expiresAt: iso(job.expires_at),
  };
}
