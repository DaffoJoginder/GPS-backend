// Operational settings an organisation sets as defaults and a site may
// override field by field (overspeed limit, notification channels, whether
// parents see the driver's phone). Pure functions, so later phases (alerts,
// parent app) can resolve a site's effective settings the same way.

export interface NotificationDefaults {
  emailEnabled: boolean;
  smsEnabled: boolean;
  pushEnabled: boolean;
}

export interface EffectiveSettings {
  overspeedLimitKmh: number;
  notificationDefaults: NotificationDefaults;
  /** When true, parents see the driver's full phone number. */
  showDriverPhone: boolean;
}

/** A site's overrides: only the keys it sets. */
export interface SiteSettings {
  overspeedLimitKmh?: number;
  notificationDefaults?: Partial<NotificationDefaults>;
  showDriverPhone?: boolean;
}

/** A change to a site's overrides: a value sets it, null removes it (back to the org default), absent keeps it. */
export interface SiteSettingsPatch {
  overspeedLimitKmh?: number | null;
  notificationDefaults?: {
    [K in keyof NotificationDefaults]?: boolean | null;
  };
  showDriverPhone?: boolean | null;
}

/** A change to the organisation defaults; absent keys keep their value. */
export interface DefaultSettingsPatch {
  overspeedLimitKmh?: number;
  notificationDefaults?: Partial<NotificationDefaults>;
  showDriverPhone?: boolean;
}

export const FALLBACK_SETTINGS: EffectiveSettings = {
  overspeedLimitKmh: 60,
  notificationDefaults: {
    emailEnabled: true,
    smsEnabled: true,
    pushEnabled: true,
  },
  showDriverPhone: false,
};

const CHANNELS = ["emailEnabled", "smsEnabled", "pushEnabled"] as const;

const isBool = (v: unknown): v is boolean => typeof v === "boolean";
const isLimit = (v: unknown): v is number =>
  typeof v === "number" && Number.isInteger(v) && v > 0;

/** The organisation's defaults, filling anything unset (or malformed in old rows) from the fallback. */
export function orgDefaults(
  stored: Partial<EffectiveSettings> | null | undefined,
): EffectiveSettings {
  const notifications = { ...FALLBACK_SETTINGS.notificationDefaults };
  for (const channel of CHANNELS) {
    const value = stored?.notificationDefaults?.[channel];
    if (isBool(value)) notifications[channel] = value;
  }
  return {
    overspeedLimitKmh: isLimit(stored?.overspeedLimitKmh)
      ? stored.overspeedLimitKmh
      : FALLBACK_SETTINGS.overspeedLimitKmh,
    notificationDefaults: notifications,
    showDriverPhone: isBool(stored?.showDriverPhone)
      ? stored.showDriverPhone
      : FALLBACK_SETTINGS.showDriverPhone,
  };
}

/** Site overrides win field by field over the organisation defaults. */
export function effectiveSettings(
  defaults: EffectiveSettings,
  overrides: SiteSettings | null | undefined,
): EffectiveSettings {
  const notifications = { ...defaults.notificationDefaults };
  for (const channel of CHANNELS) {
    const value = overrides?.notificationDefaults?.[channel];
    if (isBool(value)) notifications[channel] = value;
  }
  return {
    overspeedLimitKmh: isLimit(overrides?.overspeedLimitKmh)
      ? overrides.overspeedLimitKmh
      : defaults.overspeedLimitKmh,
    notificationDefaults: notifications,
    showDriverPhone: isBool(overrides?.showDriverPhone)
      ? overrides.showDriverPhone
      : defaults.showDriverPhone,
  };
}

/** Applies a patch to a site's overrides; keys set to null are removed. */
export function applySiteSettingsPatch(
  current: SiteSettings | null | undefined,
  patch: SiteSettingsPatch,
): SiteSettings {
  const next: SiteSettings = {};
  const overspeed =
    patch.overspeedLimitKmh === undefined
      ? current?.overspeedLimitKmh
      : patch.overspeedLimitKmh;
  if (isLimit(overspeed)) next.overspeedLimitKmh = overspeed;

  const showDriverPhone =
    patch.showDriverPhone === undefined
      ? current?.showDriverPhone
      : patch.showDriverPhone;
  if (isBool(showDriverPhone)) next.showDriverPhone = showDriverPhone;

  const notifications: Partial<NotificationDefaults> = {};
  for (const channel of CHANNELS) {
    const patched = patch.notificationDefaults?.[channel];
    const value =
      patched === undefined
        ? current?.notificationDefaults?.[channel]
        : patched;
    if (isBool(value)) notifications[channel] = value;
  }
  if (Object.keys(notifications).length > 0) {
    next.notificationDefaults = notifications;
  }
  return next;
}

/** Applies a patch to the organisation defaults (always stored complete). */
export function applyDefaultsPatch(
  current: EffectiveSettings,
  patch: DefaultSettingsPatch,
): EffectiveSettings {
  return {
    overspeedLimitKmh: patch.overspeedLimitKmh ?? current.overspeedLimitKmh,
    notificationDefaults: {
      ...current.notificationDefaults,
      ...patch.notificationDefaults,
    },
    showDriverPhone: patch.showDriverPhone ?? current.showDriverPhone,
  };
}

/** Whether transport runs at a site on `isoDate` given its holidays (for the Phase 5 scheduler). */
export function isTransportSuspendedOn(
  holidays: { date: string; suspends_transport: boolean }[],
  isoDate: string,
): boolean {
  return holidays.some((h) => h.date === isoDate && h.suspends_transport);
}
