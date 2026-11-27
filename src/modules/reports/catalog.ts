export const REPORT_CATALOG = [
  { code: 'RPT-01', name: 'Trip summary', phase: 'MVP', filters: ['from', 'to', 'schoolId', 'routeId', 'vehicleId'] },
  { code: 'RPT-02', name: 'Overspeed', phase: 'MVP', filters: ['from', 'to', 'vehicleId', 'driverId'] },
  { code: 'RPT-03', name: 'Distance travelled', phase: 'MVP', filters: ['from', 'to', 'vehicleId'] },
  { code: 'RPT-04', name: 'Alert summary', phase: 'MVP', filters: ['from', 'to', 'type', 'status', 'schoolId'] },
  { code: 'RPT-05', name: 'Stop-wise delay', phase: 'P2', filters: ['from', 'to', 'routeId'] },
  { code: 'RPT-06', name: 'Student attendance', phase: 'P2', filters: ['from', 'to', 'routeId'] },
  { code: 'RPT-07', name: 'Idle / halt', phase: 'P2', filters: ['from', 'to', 'vehicleId'] },
  { code: 'RPT-08', name: 'Device health', phase: 'P2', filters: ['from', 'to'] },
  { code: 'RPT-09', name: 'Scheduled email delivery', phase: 'P2', filters: [] },
] as const;

export type ReportCode = (typeof REPORT_CATALOG)[number]['code'];
