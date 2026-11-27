import { Inject, Injectable } from '@nestjs/common';
import { PaginationQueryDto, paginate, parseSort } from '../../../common/dto/pagination.dto.js';
import { PlatformErrorCodes } from '../../../common/constants/error-codes.js';
import { AppError } from '../../../common/errors/app.error.js';
import type { CreatePlanDto } from '../dto/create-plan.dto.js';
import type { UpdatePlanDto } from '../dto/update-plan.dto.js';
import {
  PLATFORM_STORE,
  type PlatformPlan,
  type PlatformPlanLimits,
  type PlatformStore,
} from '../persistence/platform.store.js';

@Injectable()
export class PlansService {
  constructor(@Inject(PLATFORM_STORE) private readonly store: PlatformStore) {}

  async list(query: PaginationQueryDto) {
    const { field, direction } = parseSort(query.sort, ['createdAt', 'name'], 'createdAt');
    const { rows, total } = await this.store.listPlans({
      q: query.q,
      field,
      direction,
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    });
    return paginate(rows.map((plan) => this.toPublic(plan)), total, query);
  }

  async create(dto: CreatePlanDto) {
    const plan = await this.store.createPlan({
      name: dto.name.trim(),
      limits: dto.limits,
      featureKeys: dto.featureKeys,
      isActive: dto.isActive ?? true,
    });
    return this.toPublic(plan);
  }

  async update(id: string, dto: UpdatePlanDto, override = false) {
    const plan = await this.store.findPlanById(id);
    if (!plan) throw AppError.notFound(PlatformErrorCodes.PLAN_NOT_FOUND, 'Plan not found');

    const patch: {
      name?: string;
      limits?: PlatformPlanLimits;
      featureKeys?: string[];
      isActive?: boolean;
    } = {};

    if (dto.limits) {
      await this.assertLimitDecrease(plan, dto.limits, override);
      patch.limits = { ...plan.limits, ...dto.limits };
    }
    if (dto.name !== undefined) patch.name = dto.name.trim();
    if (dto.featureKeys !== undefined) patch.featureKeys = dto.featureKeys;
    if (dto.isActive !== undefined) patch.isActive = dto.isActive;

    return this.toPublic(await this.store.updatePlan(id, patch));
  }

  private async assertLimitDecrease(plan: PlatformPlan, next: PlatformPlanLimits, override: boolean) {
    const keys = ['schools', 'vehicles', 'students', 'users', 'smsCredits'] as const;
    const decreasing = keys.filter((key) => next[key] < plan.limits[key]);
    if (decreasing.length === 0) return;

    const orgIds = await this.store.findOrgIdsOnPlan(plan.id);
    if (orgIds.length === 0) return;

    const usage = {
      users: await this.store.countUsersInOrgs(orgIds),
      vehicles: await this.store.countDevicesInOrgs(orgIds),
    };

    const violations: string[] = [];
    if (decreasing.includes('users') && next.users < usage.users) violations.push('users');
    if (decreasing.includes('vehicles') && next.vehicles < usage.vehicles) violations.push('vehicles');

    if (violations.length && !override) {
      throw AppError.conflict(
        PlatformErrorCodes.PLAN_LIMIT_BELOW_USAGE,
        'New limits are below current tenant usage. Pass override=true to force.',
        { violations, usage },
      );
    }
  }

  private toPublic(plan: PlatformPlan) {
    return {
      id: plan.id,
      name: plan.name,
      industry: plan.industry ?? null,
      limits: plan.limits,
      featureKeys: plan.featureKeys,
      isActive: plan.isActive,
      createdAt: plan.createdAt.toISOString(),
    };
  }
}
