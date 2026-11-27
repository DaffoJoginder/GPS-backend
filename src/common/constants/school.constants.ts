/** Module 04 · School Management. */

export const SCHOOL_CODE_PATTERN = /^[A-Za-z0-9_-]{2,20}$/;

export const SCHOOL_STATUS_ACTIONS = ['ACTIVATE', 'DEACTIVATE'] as const;
export type SchoolStatusAction = (typeof SCHOOL_STATUS_ACTIONS)[number];

export const DEFAULT_OVERSPEED_LIMIT_KMH = 60;

/** Loose IANA check — “Area/Location”, optionally nested (e.g. America/Argentina/Salta). */
export const IANA_TIMEZONE_PATTERN = /^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+){1,2}$/;
