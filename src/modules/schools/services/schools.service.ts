import { Inject, Injectable, Logger } from '@nestjs/common';
import { DEFAULT_OVERSPEED_LIMIT_KMH } from '../../../common/constants/school.constants.js';
import { RbacErrorCodes, SchoolErrorCodes } from '../../../common/constants/error-codes.js';
import { paginate, parseSort } from '../../../common/dto/pagination.dto.js';
import { AppError } from '../../../common/errors/app.error.js';
import type { AuthenticatedUser } from '../../../common/types/authenticated-user.js';
import { assertSchoolAccessible } from '../../access/utils/scope.util.js';
import type { CreateHolidayDto } from '../dto/create-holiday.dto.js';
import type { CreateSchoolDto } from '../dto/create-school.dto.js';
import type { ListSchoolsDto } from '../dto/list-schools.dto.js';
import type { SchoolStatusDto } from '../dto/school-status.dto.js';
import type { UpdateSchoolDto } from '../dto/update-school.dto.js';
import {
  SCHOOLS_STORE,
  type SchoolsHoliday,
  type SchoolsOrganization,
  type SchoolsSchool,
  type SchoolsStore,
} from '../persistence/schools.store.js';
import { assertValidCoordinates } from '../utils/geo.util.js';
import { resolveEffectiveSettings, type SchoolSettings } from '../utils/settings.util.js';

const FALLBACK_ORG_DEFAULTS: Required<SchoolSettings> = {
  overspeedLimitKmh: DEFAULT_OVERSPEED_LIMIT_KMH,
  notificationDefaults: { emailEnabled: true, smsEnabled: true, pushEnabled: true },
  showDriverPhone: false,
};

@Injectable()
export class SchoolsService {
  private readonly logger = new Logger(SchoolsService.name);

  constructor(@Inject(SCHOOLS_STORE) private readonly store: SchoolsStore) {}

  async list(query: ListSchoolsDto, actor: AuthenticatedUser) {
    const orgId = this.requireOrg(actor);
    const { field, direction } = parseSort(query.sort, ['name', 'code', 'createdAt'], 'name');
    if (actor.scope === 'SCHOOL' && !actor.schoolIds.length) return paginate([], 0, query);

    const { rows, total } = await this.store.listSchools({
      organizationId: orgId,
      status: query.status,
      nameContains: query.q,
      ids: actor.scope === 'SCHOOL' ? actor.schoolIds : undefined,
      sortField: field,
      sortDirection: direction,
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    });

    return paginate(rows.map((row) => this.toListItem(row)), total, query);
  }

  async detail(id: string, actor: AuthenticatedUser) {
    const school = await this.loadVisible(id, actor);
    const org = await this.store.findOrganizationById(school.organizationId);
    return this.toDetail(school, org);
  }

  async create(dto: CreateSchoolDto, actor: AuthenticatedUser) {
    const orgId = this.requireOrg(actor);
    if (actor.scope !== 'ORG') {
      throw AppError.forbidden(RbacErrorCodes.SCOPE_OUT_OF_BOUNDS, 'Only organization-wide admins can create schools');
    }
    if (dto.latitude !== undefined && dto.longitude !== undefined) {
      assertValidCoordinates(dto.latitude, dto.longitude);
    }

    await this.assertWithinPlan(orgId);
    await this.assertCodeAvailable(orgId, dto.code);

    const saved = await this.store.insertSchool({
      organizationId: orgId,
      name: dto.name.trim(),
      code: dto.code.trim(),
      board: dto.board?.trim() || null,
      address: dto.address.trim(),
      latitude: dto.latitude ?? null,
      longitude: dto.longitude ?? null,
      timezone: dto.timezone,
      contacts: dto.contacts ?? null,
      settings: (dto.settings as SchoolSettings | undefined) ?? null,
      status: 'ACTIVE',
    });
    this.logger.log(`event school.created.v1 ${JSON.stringify({ schoolId: saved.id })}`);
    const org = await this.store.findOrganizationById(orgId);
    return this.toDetail(saved, org);
  }

  async update(id: string, dto: UpdateSchoolDto, actor: AuthenticatedUser) {
    const school = await this.loadVisible(id, actor);
    if (dto.latitude !== undefined && dto.longitude !== undefined) {
      assertValidCoordinates(dto.latitude, dto.longitude);
    }

    const saved = await this.store.updateSchool(school.id, {
      ...(dto.name ? { name: dto.name.trim() } : {}),
      ...(dto.board !== undefined ? { board: dto.board?.trim() || null } : {}),
      ...(dto.address ? { address: dto.address.trim() } : {}),
      ...(dto.timezone ? { timezone: dto.timezone } : {}),
      ...(dto.latitude !== undefined ? { latitude: dto.latitude } : {}),
      ...(dto.longitude !== undefined ? { longitude: dto.longitude } : {}),
      ...(dto.contacts ? { contacts: { ...school.contacts, ...dto.contacts } } : {}),
      ...(dto.settings
        ? {
            settings: {
              ...school.settings,
              overspeedLimitKmh: dto.settings.overspeedLimitKmh ?? school.settings?.overspeedLimitKmh,
              notificationDefaults: {
                ...school.settings?.notificationDefaults,
                ...dto.settings.notificationDefaults,
              },
            },
          }
        : {}),
    });
    this.logger.log(`event school.updated.v1 ${JSON.stringify({ schoolId: saved.id })}`);
    const org = await this.store.findOrganizationById(saved.organizationId);
    return this.toDetail(saved, org);
  }

  async remove(id: string, actor: AuthenticatedUser): Promise<void> {
    const school = await this.loadVisible(id, actor);
    if (actor.scope !== 'ORG') {
      throw AppError.forbidden(RbacErrorCodes.SCOPE_OUT_OF_BOUNDS, 'Only organization-wide admins can delete schools');
    }
    const activeVehicles = school.vehicles ?? 0;
    const activeRoutes = school.routes ?? 0;
    const activeStudents = school.students ?? 0;
    if (activeVehicles > 0 || activeRoutes > 0 || activeStudents > 0) {
      throw AppError.conflict(
        SchoolErrorCodes.SCHOOL_HAS_ACTIVE_RESOURCES,
        'This school has active vehicles, routes or students',
        { activeVehicles, activeRoutes, activeStudents },
      );
    }
    await this.store.updateSchool(school.id, { deletedAt: new Date(), status: 'INACTIVE' });
  }

  async changeStatus(id: string, dto: SchoolStatusDto, actor: AuthenticatedUser) {
    const school = await this.loadVisible(id, actor);
    const status = dto.action === 'DEACTIVATE' ? 'INACTIVE' : 'ACTIVE';
    const saved = await this.store.updateSchool(school.id, { status });
    this.logger.log(
      `event school.status_changed.v1 ${JSON.stringify({ schoolId: saved.id, status: saved.status })}`,
    );
    return { id: saved.id, status: saved.status };
  }

  async listHolidays(id: string, actor: AuthenticatedUser) {
    await this.loadVisible(id, actor);
    const rows = await this.store.listHolidays(id);
    return { data: rows.map((row) => this.toHoliday(row)) };
  }

  async addHoliday(id: string, dto: CreateHolidayDto, actor: AuthenticatedUser) {
    await this.loadVisible(id, actor);
    const date = dto.date.slice(0, 10);
    const existing = await this.store.findHolidayOnDate(id, date);
    if (existing) {
      throw AppError.conflict(SchoolErrorCodes.HOLIDAY_DATE_DUPLICATE, 'A holiday already exists on this date');
    }
    const row = await this.store.insertHoliday({
      schoolId: id,
      date,
      name: dto.name?.trim() || '',
      suspendsTransport: dto.suspendsTransport ?? true,
    });
    return this.toHoliday(row);
  }

  async removeHoliday(id: string, holidayId: string, actor: AuthenticatedUser): Promise<void> {
    await this.loadVisible(id, actor);
    const row = await this.store.findHolidayInSchool(holidayId, id);
    if (!row) {
      throw AppError.notFound(SchoolErrorCodes.HOLIDAY_NOT_FOUND, 'Holiday not found');
    }
    await this.store.deleteHoliday(row.id);
  }

  async geocode(q: string) {
    const query = q.trim();
    if (query.length < 3) return { data: [] };
    const url = new URL('https://nominatim.openstreetmap.org/search');
    url.searchParams.set('q', query);
    url.searchParams.set('format', 'json');
    url.searchParams.set('limit', '5');
    const res = await fetch(url, { headers: { 'User-Agent': 'gps-tracking/1.0 (school-map-pin)' } });
    if (!res.ok) return { data: [] };
    const rows = (await res.json()) as Array<{ display_name: string; lat: string; lon: string }>;
    return {
      data: rows.map((row) => ({
        address: row.display_name,
        latitude: Number(row.lat),
        longitude: Number(row.lon),
      })),
    };
  }

  private async assertWithinPlan(organizationId: string) {
    const current = await this.store.countActiveSchools(organizationId);
    const limit = (await this.store.findSchoolPlanLimit(organizationId)) ?? Number.MAX_SAFE_INTEGER;
    if (current >= limit) {
      throw AppError.forbidden(
        SchoolErrorCodes.SCHOOL_LIMIT_REACHED,
        `This organization's plan allows up to ${limit} schools. Upgrade your plan to add more.`,
        { limit, current },
      );
    }
  }

  private async assertCodeAvailable(organizationId: string, code: string, exceptId?: string) {
    const existing = await this.store.findSchoolByCode(organizationId, code);
    if (existing && existing.id !== exceptId) {
      throw AppError.conflict(SchoolErrorCodes.SCHOOL_CODE_TAKEN, 'A school with this code already exists');
    }
  }

  private async loadVisible(id: string, actor: AuthenticatedUser) {
    const school = await this.store.findVisibleSchool(id);
    if (!school || school.organizationId !== actor.organizationId) {
      throw AppError.notFound(SchoolErrorCodes.SCHOOL_NOT_FOUND, 'School not found');
    }
    assertSchoolAccessible(actor, school.id);
    return school;
  }

  private toListItem(school: SchoolsSchool) {
    return {
      id: school.id,
      name: school.name,
      code: school.code,
      status: school.status,
      vehicles: school.vehicles ?? 0,
      routes: school.routes ?? 0,
      students: school.students ?? 0,
      address: school.address,
      timezone: school.timezone,
    };
  }

  private toDetail(school: SchoolsSchool, org: SchoolsOrganization | null) {
    const orgDefaults = {
      overspeedLimitKmh: org?.defaultSettings?.overspeedLimitKmh ?? FALLBACK_ORG_DEFAULTS.overspeedLimitKmh,
      notificationDefaults: {
        ...FALLBACK_ORG_DEFAULTS.notificationDefaults,
        ...org?.defaultSettings?.notificationDefaults,
      },
      showDriverPhone: org?.defaultSettings?.showDriverPhone === true,
    };
    return {
      id: school.id,
      name: school.name,
      code: school.code,
      status: school.status,
      board: school.board,
      address: school.address,
      latitude: school.latitude,
      longitude: school.longitude,
      timezone: school.timezone,
      contacts: school.contacts,
      settings: school.settings,
      effectiveSettings: resolveEffectiveSettings(orgDefaults, school.settings),
      vehicles: school.vehicles ?? 0,
      routes: school.routes ?? 0,
      students: school.students ?? 0,
      createdAt: school.createdAt,
    };
  }

  private toHoliday(row: SchoolsHoliday) {
    return {
      id: row.id,
      date: row.date,
      name: row.name,
      suspendsTransport: row.suspendsTransport,
    };
  }

  private requireOrg(actor: AuthenticatedUser): string {
    if (!actor.organizationId) {
      throw AppError.forbidden(RbacErrorCodes.TENANT_ONLY, 'Tenant access only');
    }
    return actor.organizationId;
  }
}
