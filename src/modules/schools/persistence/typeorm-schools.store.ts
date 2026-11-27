import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ILike, In, IsNull, Repository } from 'typeorm';
import { OrganizationEntity } from '../../../database/entities/organization.entity.js';
import { SchoolHolidayEntity } from '../../../database/entities/school-holiday.entity.js';
import { SchoolEntity } from '../../../database/entities/school.entity.js';
import { SubscriptionEntity } from '../../../database/entities/subscription.entity.js';
import { findCurrentSubscription } from '../../billing/utils/current-subscription.util.js';
import type {
  SchoolsHoliday,
  SchoolsHolidayInsert,
  SchoolsListQuery,
  SchoolsOrganization,
  SchoolsOrganizationPatch,
  SchoolsSchool,
  SchoolsSchoolInsert,
  SchoolsSchoolPatch,
  SchoolsStore,
} from './schools.store.js';

@Injectable()
export class TypeOrmSchoolsStore implements SchoolsStore {
  constructor(
    @InjectRepository(SchoolEntity) private readonly schools: Repository<SchoolEntity>,
    @InjectRepository(SchoolHolidayEntity) private readonly holidays: Repository<SchoolHolidayEntity>,
    @InjectRepository(OrganizationEntity) private readonly orgs: Repository<OrganizationEntity>,
    @InjectRepository(SubscriptionEntity) private readonly subscriptions: Repository<SubscriptionEntity>,
  ) {}

  async listSchools(query: SchoolsListQuery): Promise<{ rows: SchoolsSchool[]; total: number }> {
    const where: Record<string, unknown> = { organizationId: query.organizationId, deletedAt: IsNull() };
    if (query.status) where.status = query.status;
    if (query.nameContains) where.name = ILike(`%${query.nameContains}%`);
    if (query.ids) where.id = In(query.ids);
    const [rows, total] = await this.schools.findAndCount({
      where,
      order: { [query.sortField]: query.sortDirection },
      skip: query.skip,
      take: query.take,
    });
    return { rows: rows.map((row) => this.toSchool(row)), total };
  }

  async findVisibleSchool(id: string): Promise<SchoolsSchool | null> {
    const row = await this.schools.findOne({ where: { id, deletedAt: IsNull() } });
    return row ? this.toSchool(row) : null;
  }

  async findSchoolById(id: string): Promise<SchoolsSchool | null> {
    const row = await this.schools.findOneBy({ id });
    return row ? this.toSchool(row) : null;
  }

  async findSchoolByCode(organizationId: string, code: string): Promise<SchoolsSchool | null> {
    const row = await this.schools.findOne({
      where: { organizationId, code: ILike(code), deletedAt: IsNull() },
    });
    return row ? this.toSchool(row) : null;
  }

  countActiveSchools(organizationId: string): Promise<number> {
    return this.schools.count({ where: { organizationId, status: 'ACTIVE', deletedAt: IsNull() } });
  }

  async findSchoolPlanLimit(organizationId: string): Promise<number | null> {
    const sub = await findCurrentSubscription(this.subscriptions, organizationId);
    return sub?.plan?.limits?.schools ?? null;
  }

  async insertSchool(input: SchoolsSchoolInsert): Promise<SchoolsSchool> {
    const saved = await this.schools.save(
      this.schools.create({
        ...input,
        vehicles: 0,
        routes: 0,
        students: 0,
        deletedAt: null,
      }),
    );
    return this.toSchool(saved);
  }

  async updateSchool(id: string, patch: SchoolsSchoolPatch): Promise<SchoolsSchool> {
    const row = await this.schools.findOneByOrFail({ id });
    Object.assign(row, patch);
    return this.toSchool(await this.schools.save(row));
  }

  async listHolidays(schoolId: string): Promise<SchoolsHoliday[]> {
    const rows = await this.holidays.find({ where: { schoolId }, order: { date: 'ASC' } });
    return rows.map((row) => this.toHoliday(row));
  }

  async findHolidayOnDate(schoolId: string, date: string): Promise<SchoolsHoliday | null> {
    const row = await this.holidays.findOneBy({ schoolId, date });
    return row ? this.toHoliday(row) : null;
  }

  async findHolidayInSchool(holidayId: string, schoolId: string): Promise<SchoolsHoliday | null> {
    const row = await this.holidays.findOneBy({ id: holidayId, schoolId });
    return row ? this.toHoliday(row) : null;
  }

  async insertHoliday(input: SchoolsHolidayInsert): Promise<SchoolsHoliday> {
    const row = await this.holidays.save(this.holidays.create(input));
    return this.toHoliday(row);
  }

  async deleteHoliday(holidayId: string): Promise<void> {
    const row = await this.holidays.findOneByOrFail({ id: holidayId });
    await this.holidays.remove(row);
  }

  async findOrganizationById(id: string): Promise<SchoolsOrganization | null> {
    const row = await this.orgs.findOneBy({ id });
    return row ? this.toOrg(row) : null;
  }

  async findOrganizationByIdOrFail(id: string): Promise<SchoolsOrganization> {
    return this.toOrg(await this.orgs.findOneByOrFail({ id }));
  }

  async findOrganizationBySlug(slug: string): Promise<SchoolsOrganization | null> {
    const row = await this.orgs.findOneBy({ slug });
    return row ? this.toOrg(row) : null;
  }

  async updateOrganization(id: string, patch: SchoolsOrganizationPatch): Promise<SchoolsOrganization> {
    const row = await this.orgs.findOneByOrFail({ id });
    Object.assign(row, patch);
    return this.toOrg(await this.orgs.save(row));
  }

  private toSchool(row: SchoolEntity): SchoolsSchool {
    return {
      id: row.id,
      organizationId: row.organizationId,
      name: row.name,
      code: row.code,
      status: row.status,
      board: row.board,
      address: row.address,
      latitude: row.latitude,
      longitude: row.longitude,
      timezone: row.timezone,
      contacts: row.contacts,
      settings: row.settings,
      vehicles: row.vehicles ?? 0,
      routes: row.routes ?? 0,
      students: row.students ?? 0,
      deletedAt: row.deletedAt,
      createdAt: row.createdAt,
    };
  }

  private toHoliday(row: SchoolHolidayEntity): SchoolsHoliday {
    return {
      id: row.id,
      date: row.date,
      name: row.name,
      suspendsTransport: row.suspendsTransport,
    };
  }

  private toOrg(row: OrganizationEntity): SchoolsOrganization {
    return {
      id: row.id,
      name: row.name,
      slug: row.slug,
      logoUrl: row.logoUrl,
      contactEmail: row.contactEmail,
      contactPhone: row.contactPhone,
      smsCreditsRemaining: row.smsCreditsRemaining ?? 0,
      defaultSettings: row.defaultSettings,
    };
  }
}
