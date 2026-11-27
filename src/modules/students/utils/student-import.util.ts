const REQUIRED_HEADERS = [
  'admission_no',
  'first_name',
  'last_name',
  'class',
  'section',
  'guardian_name',
  'guardian_phone',
  'relation',
  'pickup_route_code',
  'pickup_stop_name',
  'drop_route_code',
  'drop_stop_name',
] as const;

export const STUDENT_IMPORT_MAX_ROWS = 5000;

export interface StudentImportRow {
  row: number;
  admissionNo: string;
  firstName: string;
  lastName: string;
  class: string;
  section: string;
  guardianName: string;
  guardianPhone: string;
  relation: string;
  pickupRouteCode: string;
  pickupStopName: string;
  dropRouteCode: string;
  dropStopName: string;
}

export interface StudentImportRowError {
  row: number;
  admissionNo?: string;
  error: string;
}

export interface StudentImportParseResult {
  rows: StudentImportRow[];
  errors: StudentImportRowError[];
}

const PHONE_PATTERN = /^\+?[1-9]\d{7,14}$/;

/**
 * STU-02 — parses and validates the bulk-import CSV; DB checks (admission-number
 * uniqueness, route/stop existence) are appended by StudentImportService once
 * persistence lands. Valid rows are returned separately from the error rows so
 * the caller can commit the former and hand back the latter as an error CSV.
 */
export function parseStudentImportCsv(csv: string): StudentImportParseResult {
  const lines = csv
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const rows: StudentImportRow[] = [];
  const errors: StudentImportRowError[] = [];
  if (lines.length === 0) return { rows, errors };

  const header = lines[0].split(',').map((h) => h.trim().toLowerCase());
  const missing = REQUIRED_HEADERS.filter((h) => !header.includes(h));
  if (missing.length > 0) {
    errors.push({ row: 0, error: `Missing column(s): ${missing.join(', ')}` });
    return { rows, errors };
  }

  const dataLines = lines.slice(1);
  if (dataLines.length > STUDENT_IMPORT_MAX_ROWS) {
    errors.push({ row: 0, error: `File exceeds the ${STUDENT_IMPORT_MAX_ROWS}-row limit` });
    return { rows, errors };
  }

  const col = (name: (typeof REQUIRED_HEADERS)[number]) => header.indexOf(name);
  const seenAdmissionNos = new Set<string>();

  dataLines.forEach((line, index) => {
    const rowNumber = index + 2;
    const cells = line.split(',').map((c) => c.trim());
    const get = (name: (typeof REQUIRED_HEADERS)[number]) => cells[col(name)] ?? '';

    const admissionNo = get('admission_no');
    const firstName = get('first_name');
    const guardianPhone = get('guardian_phone');

    if (!admissionNo || !firstName) {
      errors.push({ row: rowNumber, admissionNo, error: 'admission_no and first_name are required' });
      return;
    }
    if (seenAdmissionNos.has(admissionNo)) {
      errors.push({ row: rowNumber, admissionNo, error: 'Duplicate admission_no within this file' });
      return;
    }
    if (!PHONE_PATTERN.test(guardianPhone)) {
      errors.push({ row: rowNumber, admissionNo, error: 'guardian_phone must be a valid phone number' });
      return;
    }
    seenAdmissionNos.add(admissionNo);

    rows.push({
      row: rowNumber,
      admissionNo,
      firstName,
      lastName: get('last_name'),
      class: get('class'),
      section: get('section'),
      guardianName: get('guardian_name'),
      guardianPhone,
      relation: get('relation'),
      pickupRouteCode: get('pickup_route_code'),
      pickupStopName: get('pickup_stop_name'),
      dropRouteCode: get('drop_route_code'),
      dropStopName: get('drop_stop_name'),
    });
  });

  return { rows, errors };
}
