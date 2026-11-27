export const SCHOOLS_STORE = Symbol('SCHOOLS_STORE');

export type SchoolsStatus = 'ACTIVE' | 'INACTIVE';

export type SchoolsSettings = {
  overspeedLimitKmh?: number;
  notificationDefaults?: Record<string, boolean>;
  showDriverPhone?: boolean;
};

export type SchoolsContacts = { name?: string; email?: string; phone?: string };

export type SchoolsSchool = {
  id: string;
  organizationId: string;
  name: string;
  code: string;
  status: SchoolsStatus;
  board: string | null;
  address: string;
  latitude: number | null;
  longitude: number | null;
  timezone: string;
  contacts: SchoolsContacts | null;
  settings: SchoolsSettings | null;
  vehicles: number;
  routes: number;
  students: number;
  deletedAt: Date | null;
  createdAt: Date;
};

export type SchoolsOrganization = {
  id: string;
  name: string;
  slug: string;
  logoUrl: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  smsCreditsRemaining: number;
  defaultSettings: SchoolsSettings | null;
};

export type SchoolsHoliday = {
  id: string;
  date: string;
  name: string;
  suspendsTransport: boolean;
};

export type SchoolsListQuery = {
  organizationId: string;
  status?: SchoolsStatus;
  nameContains?: string;
  ids?: string[];
  sortField: string;
  sortDirection: 'ASC' | 'DESC';
  skip: number;
  take: number;
};

export type SchoolsSchoolInsert = {
  organizationId: string;
  name: string;
  code: string;
  board: string | null;
  address: string;
  latitude: number | null;
  longitude: number | null;
  timezone: string;
  contacts: SchoolsContacts | null;
  settings: SchoolsSettings | null;
  status: SchoolsStatus;
};

export type SchoolsSchoolPatch = Partial<{
  name: string;
  board: string | null;
  address: string;
  timezone: string;
  latitude: number | null;
  longitude: number | null;
  contacts: SchoolsContacts | null;
  settings: SchoolsSettings | null;
  status: SchoolsStatus;
  deletedAt: Date | null;
  vehicles: number;
  routes: number;
  students: number;
}>;

export type SchoolsOrganizationPatch = Partial<{
  name: string;
  logoUrl: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  defaultSettings: SchoolsSettings | null;
}>;

export type SchoolsHolidayInsert = {
  schoolId: string;
  date: string;
  name: string;
  suspendsTransport: boolean;
};

/** Persistence port — TypeORM today, any store later. No query-engine types here. */
export interface SchoolsStore {
  listSchools(query: SchoolsListQuery): Promise<{ rows: SchoolsSchool[]; total: number }>;
  findVisibleSchool(id: string): Promise<SchoolsSchool | null>;
  findSchoolById(id: string): Promise<SchoolsSchool | null>;
  findSchoolByCode(organizationId: string, code: string): Promise<SchoolsSchool | null>;
  countActiveSchools(organizationId: string): Promise<number>;
  findSchoolPlanLimit(organizationId: string): Promise<number | null>;
  insertSchool(input: SchoolsSchoolInsert): Promise<SchoolsSchool>;
  updateSchool(id: string, patch: SchoolsSchoolPatch): Promise<SchoolsSchool>;
  listHolidays(schoolId: string): Promise<SchoolsHoliday[]>;
  findHolidayOnDate(schoolId: string, date: string): Promise<SchoolsHoliday | null>;
  findHolidayInSchool(holidayId: string, schoolId: string): Promise<SchoolsHoliday | null>;
  insertHoliday(input: SchoolsHolidayInsert): Promise<SchoolsHoliday>;
  deleteHoliday(holidayId: string): Promise<void>;
  findOrganizationById(id: string): Promise<SchoolsOrganization | null>;
  findOrganizationByIdOrFail(id: string): Promise<SchoolsOrganization>;
  findOrganizationBySlug(slug: string): Promise<SchoolsOrganization | null>;
  updateOrganization(id: string, patch: SchoolsOrganizationPatch): Promise<SchoolsOrganization>;
}
