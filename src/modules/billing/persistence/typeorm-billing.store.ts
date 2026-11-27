import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Not, Repository } from 'typeorm';
import { CURRENT_SUBSCRIPTION_STATUSES, type SubscriptionStatus } from '../../../common/constants/billing.constants.js';
import type { Industry } from '../../../common/constants/industry.constants.js';
import type { OrgStatus, SubscriptionCycle } from '../../../common/constants/platform.constants.js';
import { RIDER_PERSONA_VALUES } from '../../../common/constants/user.constants.js';
import { InvoiceEntity } from '../../../database/entities/invoice.entity.js';
import { OrganizationEntity } from '../../../database/entities/organization.entity.js';
import { PlanEntity } from '../../../database/entities/plan.entity.js';
import { SchoolEntity } from '../../../database/entities/school.entity.js';
import { StudentEntity } from '../../../database/entities/student.entity.js';
import { SubscriptionEntity } from '../../../database/entities/subscription.entity.js';
import { UserEntity } from '../../../database/entities/user.entity.js';
import { VehicleEntity } from '../../../database/entities/vehicle.entity.js';
import { findCurrentSubscription } from '../utils/current-subscription.util.js';
import type {
  BillingInvoice,
  BillingInvoiceSummaryRow,
  BillingOrg,
  BillingPlan,
  BillingSortPage,
  BillingStore,
  BillingSubscription,
  BillingSubscriptionListItem,
  BillingSubscriptionSummaryRow,
  BillingUsageCounts,
} from './billing.store.js';

@Injectable()
export class TypeOrmBillingStore implements BillingStore {
  constructor(
    @InjectRepository(OrganizationEntity) private readonly orgs: Repository<OrganizationEntity>,
    @InjectRepository(PlanEntity) private readonly plans: Repository<PlanEntity>,
    @InjectRepository(SubscriptionEntity) private readonly subscriptions: Repository<SubscriptionEntity>,
    @InjectRepository(InvoiceEntity) private readonly invoices: Repository<InvoiceEntity>,
    @InjectRepository(SchoolEntity) private readonly schools: Repository<SchoolEntity>,
    @InjectRepository(VehicleEntity) private readonly vehicles: Repository<VehicleEntity>,
    @InjectRepository(StudentEntity) private readonly students: Repository<StudentEntity>,
    @InjectRepository(UserEntity) private readonly users: Repository<UserEntity>,
  ) {}

  async findOrgById(id: string): Promise<BillingOrg | null> {
    const row = await this.orgs.findOneBy({ id });
    return row ? this.toOrg(row) : null;
  }

  async findAllOrgs(): Promise<BillingOrg[]> {
    const rows = await this.orgs.find();
    return rows.map((row) => this.toOrg(row));
  }

  async findPlanById(id: string): Promise<BillingPlan | null> {
    const row = await this.plans.findOneBy({ id });
    return row ? this.toPlan(row) : null;
  }

  async findCurrentSubscription(organizationId: string): Promise<BillingSubscription | null> {
    const row = await findCurrentSubscription(this.subscriptions, organizationId);
    return row ? this.toSubscription(row) : null;
  }

  async listInvoicesForOrg(
    organizationId: string,
    skip: number,
    take: number,
  ): Promise<{ rows: BillingInvoice[]; total: number }> {
    const [rows, total] = await this.invoices.findAndCount({
      where: { organizationId },
      order: { createdAt: 'DESC' },
      skip,
      take,
    });
    return { rows: rows.map((row) => this.toInvoice(row)), total };
  }

  async expireSubscription(id: string, today: string): Promise<void> {
    const row = await this.subscriptions.findOneByOrFail({ id });
    row.status = 'EXPIRED';
    if (!row.endDate || row.endDate > today) row.endDate = today;
    await this.subscriptions.save(row);
  }

  async createPaidSubscription(input: {
    organizationId: string;
    planId: string;
    cycle: SubscriptionCycle;
    startDate: string;
    endDate: string | null;
  }): Promise<BillingSubscription> {
    const row = await this.subscriptions.save(
      this.subscriptions.create({
        organizationId: input.organizationId,
        planId: input.planId,
        cycle: input.cycle,
        kind: 'PAID',
        status: 'ACTIVE',
        startDate: input.startDate,
        endDate: input.endDate,
        graceEndsAt: null,
      }),
    );
    const plan = await this.plans.findOneBy({ id: input.planId });
    row.plan = plan ?? row.plan;
    return this.toSubscription(row);
  }

  async activateOrg(id: string): Promise<void> {
    const org = await this.orgs.findOneByOrFail({ id });
    org.status = 'ACTIVE';
    org.statusReason = null;
    await this.orgs.save(org);
  }

  async markSubscriptionGrace(id: string, graceEndsAt: string): Promise<BillingSubscription> {
    const row = await this.subscriptions.findOne({ where: { id }, relations: ['plan'] });
    if (!row) throw new Error(`Subscription ${id} not found`);
    row.status = 'GRACE';
    row.graceEndsAt = graceEndsAt;
    return this.toSubscription(await this.subscriptions.save(row));
  }

  async markSubscriptionPastDue(id: string): Promise<BillingSubscription> {
    const row = await this.subscriptions.findOne({ where: { id }, relations: ['plan'] });
    if (!row) throw new Error(`Subscription ${id} not found`);
    row.status = 'PAST_DUE';
    return this.toSubscription(await this.subscriptions.save(row));
  }

  async suspendForNonPayment(organizationId: string, subscriptionId: string, reason: string): Promise<void> {
    const subscription = await this.subscriptions.findOneByOrFail({ id: subscriptionId });
    subscription.status = 'SUSPENDED';
    await this.subscriptions.save(subscription);
    const org = await this.orgs.findOneByOrFail({ id: organizationId });
    if (org.status !== 'CANCELLED' && org.status !== 'SUSPENDED') {
      org.status = 'SUSPENDED';
      org.statusReason = reason;
      await this.orgs.save(org);
      await this.users.increment({ organizationId: org.id }, 'tokenVersion', 1);
    }
  }

  async countUsage(organizationId: string): Promise<BillingUsageCounts> {
    const [schools, vehicles, students, users] = await Promise.all([
      this.schools.count({ where: { organizationId, status: 'ACTIVE', deletedAt: IsNull() } }),
      this.vehicles.count({ where: { organizationId } }),
      this.students.count({ where: { organizationId, status: 'ACTIVE' } }),
      this.users.count({
        where: { organizationId, status: In(['ACTIVE', 'INVITED']), persona: Not(In([...RIDER_PERSONA_VALUES])) },
      }),
    ]);
    return { schools, vehicles, students, users };
  }

  async findInvoiceByProviderEvent(provider: string, providerEventId: string): Promise<BillingInvoice | null> {
    const row = await this.invoices.findOneBy({ provider, providerEventId });
    return row ? this.toInvoice(row) : null;
  }

  async findLatestInvoiceNumberForFy(fy: string): Promise<string | null> {
    const latest = await this.invoices
      .createQueryBuilder('invoice')
      .where('invoice.number LIKE :prefix', { prefix: `BT/${fy}/%` })
      .orderBy('invoice.number', 'DESC')
      .getOne();
    return latest?.number ?? null;
  }

  async createInvoice(input: {
    organizationId: string;
    subscriptionId: string | null;
    number: string;
    status: 'ISSUED' | 'PAID';
    kind: 'MANUAL' | 'PAYMENT';
    amountPaise: number;
    periodStart: string | null;
    periodEnd: string | null;
    provider: string | null;
    providerEventId: string | null;
  }): Promise<BillingInvoice> {
    const row = await this.invoices.save(
      this.invoices.create({
        organizationId: input.organizationId,
        subscriptionId: input.subscriptionId,
        number: input.number,
        status: input.status,
        kind: input.kind,
        amountPaise: input.amountPaise,
        currency: 'INR',
        periodStart: input.periodStart,
        periodEnd: input.periodEnd,
        provider: input.provider,
        providerEventId: input.providerEventId,
        pdfUrl: null,
      }),
    );
    return this.toInvoice(row);
  }

  async listSubscriptions(
    query: BillingSortPage & { status?: SubscriptionStatus },
  ): Promise<{ rows: BillingSubscriptionListItem[]; total: number }> {
    const where: Record<string, unknown> = {};
    if (query.status) where.status = query.status;
    else where.status = In([...CURRENT_SUBSCRIPTION_STATUSES, 'SUSPENDED']);
    const [rows, total] = await this.subscriptions.findAndCount({
      where,
      relations: ['plan', 'organization'],
      order: { [query.field]: query.direction },
      skip: query.skip,
      take: query.take,
    });
    return {
      rows: rows.map((row) => ({
        id: row.id,
        organizationId: row.organizationId,
        organizationName: row.organization?.name ?? null,
        organizationStatus: row.organization?.status ?? null,
        planName: row.plan?.name ?? null,
        planId: row.planId,
        status: row.status,
        kind: row.kind,
        cycle: row.cycle,
        startDate: row.startDate,
        endDate: row.endDate,
        graceEndsAt: row.graceEndsAt,
      })),
      total,
    };
  }

  async listCurrentAndSuspendedSubscriptions(): Promise<BillingSubscriptionSummaryRow[]> {
    const rows = await this.subscriptions.find({
      where: { status: In([...CURRENT_SUBSCRIPTION_STATUSES, 'SUSPENDED']) },
      relations: ['organization'],
    });
    return rows.map((row) => ({
      status: row.status,
      endDate: row.endDate,
      organizationStatus: (row.organization?.status ?? null) as OrgStatus | null,
    }));
  }

  async listInvoiceTotals(): Promise<BillingInvoiceSummaryRow[]> {
    const rows = await this.invoices.find();
    return rows.map((row) => ({ status: row.status, amountPaise: row.amountPaise }));
  }

  async listInvoicesPage(skip: number, take: number): Promise<{ rows: BillingInvoice[]; total: number }> {
    const [rows, total] = await this.invoices.findAndCount({
      order: { createdAt: 'DESC' },
      skip,
      take,
    });
    return { rows: rows.map((row) => this.toInvoice(row)), total };
  }

  async findOrgNames(ids: string[]): Promise<{ id: string; name: string }[]> {
    if (!ids.length) return [];
    const rows = await this.orgs.find({ where: { id: In(ids) } });
    return rows.map((row) => ({ id: row.id, name: row.name }));
  }

  async ensureCataloguePlan(input: {
    name: string;
    industry: Industry;
    limits: BillingPlan['limits'];
    featureKeys: string[];
  }): Promise<boolean> {
    const existing = await this.plans.findOne({ where: { name: input.name } });
    if (existing) return false;
    await this.plans.save(
      this.plans.create({
        name: input.name,
        industry: input.industry,
        limits: { ...input.limits },
        featureKeys: [...input.featureKeys],
        isActive: true,
      }),
    );
    return true;
  }

  private toOrg(row: OrganizationEntity): BillingOrg {
    return {
      id: row.id,
      status: row.status,
      statusReason: row.statusReason,
      smsCreditsRemaining: row.smsCreditsRemaining,
    };
  }

  private toPlan(row: PlanEntity): BillingPlan {
    return {
      id: row.id,
      name: row.name,
      industry: row.industry ?? null,
      limits: row.limits,
      featureKeys: row.featureKeys,
      isActive: row.isActive,
    };
  }

  private toSubscription(row: SubscriptionEntity): BillingSubscription {
    return {
      id: row.id,
      organizationId: row.organizationId,
      planId: row.planId,
      cycle: row.cycle,
      kind: row.kind,
      status: row.status,
      startDate: row.startDate,
      endDate: row.endDate,
      graceEndsAt: row.graceEndsAt,
      plan: row.plan ? this.toPlan(row.plan) : null,
    };
  }

  private toInvoice(row: InvoiceEntity): BillingInvoice {
    return {
      id: row.id,
      organizationId: row.organizationId,
      subscriptionId: row.subscriptionId,
      number: row.number,
      status: row.status,
      kind: row.kind,
      amountPaise: row.amountPaise,
      currency: row.currency,
      gstin: row.gstin,
      hsn: row.hsn,
      cgstPaise: row.cgstPaise,
      sgstPaise: row.sgstPaise,
      igstPaise: row.igstPaise,
      pdfUrl: row.pdfUrl,
      periodStart: row.periodStart,
      periodEnd: row.periodEnd,
      createdAt: row.createdAt,
    };
  }
}
