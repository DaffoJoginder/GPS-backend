export interface SchoolSettings {
  overspeedLimitKmh?: number;
  notificationDefaults?: Record<string, boolean>;
  showDriverPhone?: boolean;
}

/** School settings override organization defaults, field by field. */
export function resolveEffectiveSettings(
  orgDefaults: Required<SchoolSettings>,
  schoolOverrides: SchoolSettings | null | undefined,
): Required<SchoolSettings> {
  return {
    overspeedLimitKmh: schoolOverrides?.overspeedLimitKmh ?? orgDefaults.overspeedLimitKmh,
    notificationDefaults: {
      ...orgDefaults.notificationDefaults,
      ...schoolOverrides?.notificationDefaults,
    },
    showDriverPhone: schoolOverrides?.showDriverPhone ?? orgDefaults.showDriverPhone,
  };
}
