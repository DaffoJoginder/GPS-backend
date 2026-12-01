import type { ReportColumn } from "./report.catalogue.js";

/**
 * One CSV field (RFC 4180). Text that a spreadsheet would run as a formula
 * (starting with = + - @ or a tab/CR) is prefixed with a quote, so an
 * exported name like "=HYPERLINK(...)" stays text (CSV injection).
 */
export function csvField(value: unknown, type: ReportColumn["type"]): string {
  if (value === null || value === undefined) return "";
  let text =
    value instanceof Date
      ? value.toISOString()
      : typeof value === "boolean"
        ? value
          ? "true"
          : "false"
        : String(value);
  if ((type === "text" || type === "code") && /^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function csvLine(
  columns: readonly ReportColumn[],
  row: Record<string, unknown>,
): string {
  return `${columns.map((c) => csvField(row[c.key], c.type)).join(",")}\r\n`;
}

export function csvHeader(columns: readonly ReportColumn[]): string {
  // BOM so spreadsheet apps read UTF-8 names correctly.
  return `\uFEFF${columns.map((c) => c.key).join(",")}\r\n`;
}
