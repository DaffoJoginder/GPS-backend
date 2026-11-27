/** Indian financial year label, e.g. 24 Sep 2026 → 2026-27. */
export function financialYearLabel(date = new Date()) {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  const start = month >= 3 ? year : year - 1;
  return `${start}-${String(start + 1).slice(-2)}`;
}

export function nextInvoiceNumber(latestInYear: string | null, date = new Date()) {
  const fy = financialYearLabel(date);
  const prefix = `BT/${fy}/`;
  const seq = latestInYear?.startsWith(prefix) ? Number(latestInYear.slice(prefix.length)) + 1 : 1;
  return `${prefix}${String(Number.isFinite(seq) ? seq : 1).padStart(6, '0')}`;
}
