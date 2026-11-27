export interface SchoolHoliday {
  date: string; // ISO yyyy-mm-dd
  suspendsTransport: boolean;
}

/**
 * SCH-07 (P2) — on holiday dates with suspends_transport=true, the trip
 * scheduler skips the school. Pure so module 06's scheduler can reuse it
 * without importing this whole module.
 */
export function isTransportSuspendedOn(holidays: SchoolHoliday[], isoDate: string): boolean {
  return holidays.some((h) => h.date === isoDate && h.suspendsTransport);
}
