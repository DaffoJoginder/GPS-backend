import { isValidImeiFormat } from './device.util.js';

export interface DeviceImportRow {
  row: number;
  imei: string;
  simNumber?: string;
  protocol?: string;
  model?: string;
}

export interface DeviceImportRowError {
  row: number;
  imei?: string;
  error: string;
}

export interface DeviceImportParseResult {
  rows: DeviceImportRow[];
  errors: DeviceImportRowError[];
}

const REQUIRED_HEADERS = ['imei', 'sim_number', 'protocol', 'model'] as const;

/**
 * Parses the bulk-import CSV (PLT-06) and validates each row's shape/format —
 * pure and DB-free. Duplicate-IMEI and org-allocation checks happen in
 * DevicesService once persistence lands, and are appended to the same
 * `errors` array by row number so the caller reports one unified report.
 */
export function parseDeviceImportCsv(csv: string): DeviceImportParseResult {
  const lines = csv
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  const rows: DeviceImportRow[] = [];
  const errors: DeviceImportRowError[] = [];

  if (lines.length === 0) return { rows, errors };

  const header = lines[0].split(',').map((h) => h.trim().toLowerCase());
  const missingHeaders = REQUIRED_HEADERS.filter((h) => !header.includes(h));
  if (missingHeaders.length > 0) {
    errors.push({ row: 0, error: `Missing column(s): ${missingHeaders.join(', ')}` });
    return { rows, errors };
  }

  const col = (name: (typeof REQUIRED_HEADERS)[number]) => header.indexOf(name);
  const seenInFile = new Set<string>();

  lines.slice(1).forEach((line, index) => {
    const rowNumber = index + 2; // +1 for header, +1 for 1-based row numbers
    const cells = line.split(',').map((c) => c.trim());
    const imei = cells[col('imei')] ?? '';

    if (!imei) {
      errors.push({ row: rowNumber, error: 'IMEI is required' });
      return;
    }
    if (!isValidImeiFormat(imei)) {
      errors.push({ row: rowNumber, imei, error: 'IMEI must be exactly 15 digits' });
      return;
    }
    if (seenInFile.has(imei)) {
      errors.push({ row: rowNumber, imei, error: 'Duplicate IMEI within this file' });
      return;
    }
    seenInFile.add(imei);

    rows.push({
      row: rowNumber,
      imei,
      simNumber: cells[col('sim_number')] || undefined,
      protocol: cells[col('protocol')] || undefined,
      model: cells[col('model')] || undefined,
    });
  });

  return { rows, errors };
}
