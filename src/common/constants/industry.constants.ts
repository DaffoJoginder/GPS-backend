/** Industry SKU switch. One binary serves school, corporate shuttle, and goods/asset fleet. */

export const INDUSTRIES = ['SCHOOL', 'SHUTTLE', 'FLEET'] as const;
export type Industry = (typeof INDUSTRIES)[number];

export const INDUSTRY_MODULES = [
  'sites',
  'fleet',
  'transport',
  'tracking',
  'alerts',
  'passengers',
  'school',
] as const;
export type IndustryModule = (typeof INDUSTRY_MODULES)[number];

export const CORE_MODULES: IndustryModule[] = [
  'sites',
  'fleet',
  'transport',
  'tracking',
  'alerts',
];

export const MODULES_BY_INDUSTRY: Record<Industry, IndustryModule[]> = {
  SCHOOL: [...CORE_MODULES, 'passengers', 'school'],
  SHUTTLE: [...CORE_MODULES, 'passengers'],
  FLEET: [...CORE_MODULES],
};

export function modulesForIndustry(industry: Industry): IndustryModule[] {
  return MODULES_BY_INDUSTRY[industry] ?? MODULES_BY_INDUSTRY.SCHOOL;
}

export function hasIndustryModule(
  enabled: readonly string[] | null | undefined,
  module: IndustryModule,
): boolean {
  return (enabled ?? []).includes(module);
}

export interface IndustryLabels {
  site: string;
  sites: string;
  passenger: string;
  passengers: string;
  guardian: string;
  riderApp: string;
  siteAdmin: string;
}

export const INDUSTRY_LABELS: Record<Industry, IndustryLabels> = {
  SCHOOL: {
    site: 'School',
    sites: 'Schools',
    passenger: 'Student',
    passengers: 'Students',
    guardian: 'Parent',
    riderApp: 'Parent app',
    siteAdmin: 'School Admin',
  },
  SHUTTLE: {
    site: 'Site',
    sites: 'Sites',
    passenger: 'Rider',
    passengers: 'Riders',
    guardian: 'Guardian',
    riderApp: 'Rider app',
    siteAdmin: 'Site Admin',
  },
  FLEET: {
    site: 'Site',
    sites: 'Sites',
    passenger: 'Passenger',
    passengers: 'Passengers',
    guardian: 'Contact',
    riderApp: 'Rider app',
    siteAdmin: 'Site Admin',
  },
};

export function labelsForIndustry(industry: Industry | null | undefined): IndustryLabels {
  return INDUSTRY_LABELS[industry ?? 'SCHOOL'];
}

/**
 * Phase 3 physical names. TypeScript still uses schoolId / StudentEntity;
 * `SchemaMap` + `SiteAliasInterceptor` are the only alias layer.
 */
export const PHASE3_SCHEMA_RENAME = {
  tables: {
    schools: 'sites',
    students: 'passengers',
  },
  columns: {
    school_id: 'site_id',
  },
  split: {
    passengers: ['id', 'organization_id', 'site_id', 'external_id', 'first_name', 'last_name', 'status'],
    school_student_profiles: ['passenger_id', 'admission_no', 'class', 'section', 'board'],
  },
  personas: {
    SCA: 'site_admin',
    PA: 'rider',
  },
} as const;
