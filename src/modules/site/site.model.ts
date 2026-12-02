import type { EffectiveSettings, SiteSettings } from "./settings.js";

export const SITE_STATUSES = ["ACTIVE", "INACTIVE"] as const;
export type SiteStatus = (typeof SITE_STATUSES)[number];

/** Site codes appear on printed ID cards and reports, so they never change after creation. */
export const SITE_CODE_PATTERN = /^[A-Za-z0-9_-]{2,20}$/;

export interface SiteContacts {
  name: string | null;
  email: string | null;
  phone: string | null;
}

export interface Site {
  id: string;
  organization_id: string;
  name: string;
  code: string;
  status: SiteStatus;
  board: string | null;
  address: string;
  latitude: number | null;
  longitude: number | null;
  timezone: string;
  contacts: SiteContacts | null;
  settings: SiteSettings | null;
  deleted_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

export interface SiteHoliday {
  id: string;
  organization_id: string;
  site_id: string;
  /** `date` columns come back as YYYY-MM-DD strings (see core/db). */
  date: string;
  name: string;
  suspends_transport: boolean;
  created_at: Date;
}

/** The organisation row as far as its profile goes (the id is the tenant). */
export interface OrganizationProfileRow {
  id: string;
  slug: string;
  name: string;
  industry: string;
  timezone: string;
  logo_url: string | null;
  logo_file_id: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  default_settings: Partial<EffectiveSettings> | null;
}

export interface SiteUsage {
  vehicles: number;
  staff: number;
  /** Users holding a role assignment at this site. */
  users: number;
  routes: number;
  /** Passengers who haven't left. */
  passengers: number;
}

export interface SiteListItem {
  id: string;
  name: string;
  code: string;
  status: SiteStatus;
  board: string | null;
  address: string;
  latitude: number | null;
  longitude: number | null;
  timezone: string;
  vehicleCount: number;
  staffCount: number;
  createdAt: string;
}

export interface SiteDetail extends SiteListItem {
  contacts: SiteContacts | null;
  settings: SiteSettings;
  effectiveSettings: EffectiveSettings;
  updatedAt: string;
}

export interface SiteOption {
  id: string;
  name: string;
  code: string;
  status: SiteStatus;
}

export interface HolidayView {
  id: string;
  date: string;
  name: string;
  suspendsTransport: boolean;
}

export interface OrganizationProfile {
  id: string;
  slug: string;
  name: string;
  industry: string;
  timezone: string;
  logoUrl: string | null;
  /** Uploaded logo (files, purpose ORG_LOGO); bytes at GET /api/files/:id/content. */
  logoFileId: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  defaultSettings: EffectiveSettings;
}

export function toSiteListItem(
  site: Site,
  usage: Pick<SiteUsage, "vehicles" | "staff">,
): SiteListItem {
  return {
    id: site.id,
    name: site.name,
    code: site.code,
    status: site.status,
    board: site.board,
    address: site.address,
    latitude: site.latitude,
    longitude: site.longitude,
    timezone: site.timezone,
    vehicleCount: usage.vehicles,
    staffCount: usage.staff,
    createdAt: site.created_at.toISOString(),
  };
}

export function toHolidayView(row: SiteHoliday): HolidayView {
  return {
    id: row.id,
    date: row.date,
    name: row.name,
    suspendsTransport: row.suspends_transport,
  };
}
