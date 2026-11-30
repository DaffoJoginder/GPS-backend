import type { Knex } from "knex";
import { AuditRepository } from "../../core/audit/index.js";
import type { ReportRepos } from "./report.service.js";
import { ExportJobsRepository, ReportRepository } from "./repository/index.js";

export function createReportRepos(db: Knex): ReportRepos {
  const reports = new ReportRepository(db);
  return {
    reports,
    jobs: new ExportJobsRepository(db),
    audit: new AuditRepository(db),
    timezone: (orgId) => reports.timezone(orgId),
  };
}
