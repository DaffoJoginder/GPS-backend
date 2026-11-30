const PLACEHOLDER = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;

/** {{name}} → value; a missing value renders empty (never the raw placeholder in an SMS). */
export function renderTemplate(
  body: string,
  variables: Record<string, string | number | null | undefined>,
): string {
  return body
    .replace(PLACEHOLDER, (_match, key: string) => {
      const value = variables[key];
      return value === undefined || value === null ? "" : String(value);
    })
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

/** Placeholders a template uses that aren't in `allowed` (refused on save). */
export function unknownPlaceholders(body: string, allowed: string[]): string[] {
  const unknown = new Set<string>();
  for (const match of body.matchAll(PLACEHOLDER)) {
    if (!allowed.includes(match[1])) unknown.add(match[1]);
  }
  return [...unknown];
}

/** Server-side labels for alert types in SMS/email/push (the UI translates its own). */
const ALERT_TYPE_LABELS: Record<string, Record<string, string>> = {
  en: {
    OVERSPEED: "Overspeed",
    SOS: "SOS",
    DEVICE_OFFLINE: "Tracker offline",
    POWER_CUT: "Power cut",
    LOW_BATTERY: "Low battery",
    TAMPER: "Tamper",
    GEOFENCE_ENTER: "Geofence entry",
    GEOFENCE_EXIT: "Geofence exit",
  },
};

export function alertTypeLabel(type: string, language: string): string {
  return (
    (ALERT_TYPE_LABELS[language] ?? ALERT_TYPE_LABELS.en)[type] ??
    ALERT_TYPE_LABELS.en[type] ??
    type
  );
}

/** e.g. "30 Nov, 14:05" in the organisation's time zone. */
export function formatTime(
  iso: string | null | undefined,
  timeZone: string,
  language: string,
): string {
  if (!iso) return "";
  try {
    return new Intl.DateTimeFormat(language, {
      timeZone,
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(new Date(iso));
  } catch {
    return new Date(iso).toISOString();
  }
}
