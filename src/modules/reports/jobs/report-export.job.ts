import { createHash, randomBytes } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { ListReportDto } from '../dto/list-report.dto.js';
import { REPORTS_STORE, type ReportsStore } from '../persistence/reports.store.js';
import type { ReportsService } from '../services/reports.service.js';

const EXPORT_DIR = join(process.cwd(), 'storage', 'exports');
const SIGNED_TTL_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class ReportExportJob {
  private readonly logger = new Logger(ReportExportJob.name);

  constructor(@Inject(REPORTS_STORE) private readonly store: ReportsStore) {}

  async run(jobId: string, reports: ReportsService, actor: Parameters<ReportsService['allRows']>[2]) {
    const job = await this.store.findExportJobById(jobId);
    if (!job) return;
    await this.store.markExportRunning(job.id);
    try {
      const { columns, rows } = await reports.allRows(job.reportCode, job.filters as Partial<ListReportDto>, actor);
      await mkdir(EXPORT_DIR, { recursive: true });
      const token = randomBytes(24).toString('hex');
      const ext = job.format === 'pdf' ? 'pdf' : 'csv';
      const filePath = join(EXPORT_DIR, `${job.id}.${ext}`);
      const body = job.format === 'pdf' ? this.toPdf(job.reportCode, columns, rows) : this.toCsv(columns, rows);
      await writeFile(filePath, body);
      await this.store.completeExportJob(job.id, {
        totalRows: rows.length,
        filePath,
        downloadToken: token,
        downloadExpiresAt: new Date(Date.now() + SIGNED_TTL_MS),
        completedAt: new Date(),
      });
      this.logger.log(`Export ${job.id} wrote ${rows.length} rows`);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Export failed';
      await this.store.failExportJob(job.id, message, new Date());
      this.logger.warn(`Export ${job.id} failed: ${message}`);
    }
  }

  fingerprint(token: string) {
    return createHash('sha256').update(token).digest('hex').slice(0, 12);
  }

  private toCsv(columns: string[], rows: Record<string, unknown>[]) {
    const header = columns.join(',');
    const lines = rows.map((row) =>
      columns
        .map((col) => {
          const value = row[col] == null ? '' : String(row[col]);
          return /["',\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
        })
        .join(','),
    );
    return `\uFEFF${[header, ...lines].join('\n')}`;
  }

  private toPdf(title: string, columns: string[], rows: Record<string, unknown>[]) {
    const lines = [
      title,
      columns.join(' | '),
      ...rows.slice(0, 80).map((row) => columns.map((col) => String(row[col] ?? '')).join(' | ')),
    ];
    if (rows.length > 80) lines.push(`… ${rows.length - 80} more rows (download xlsx for the full file)`);
    const escaped = lines
      .map((line, index) => {
        const y = 760 - index * 12;
        const safe = line.replaceAll('\\', '\\\\').replaceAll('(', '\\(').replaceAll(')', '\\)');
        return `BT /F1 8 Tf 36 ${y} Td (${safe.slice(0, 110)}) Tj ET`;
      })
      .join('\n');
    const stream = `${escaped}\n`;
    return `%PDF-1.4
1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj
2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj
3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj
4 0 obj << /Length ${Buffer.byteLength(stream)} >> stream
${stream}
endstream endobj
5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Courier >> endobj
trailer << /Root 1 0 R >>
%%EOF
`;
  }
}
