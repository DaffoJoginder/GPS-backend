import { Inject, Injectable, Logger } from '@nestjs/common';
import { modulesForIndustry } from '../../../common/constants/industry.constants.js';
import { abilityCacheKey } from '../../../common/constants/rbac.constants.js';
import { filterPermissionsByIndustry } from '../utils/industry-module.util.js';
import { filterPermissionsByPlan } from '../utils/plan-feature.util.js';
import { RedisService } from '../../../common/redis/redis.service.js';
import { ACCESS_STORE, type AccessStore } from '../persistence/access.store.js';
import type { UserScope } from '../../../common/types/authenticated-user.js';

export interface Ability {
  permissions: string[];
  scope: UserScope;
  schoolIds: string[];
}

const CACHE_TTL_SECONDS = 600;

@Injectable()
export class AbilityService {
  static cacheKeyFor = abilityCacheKey;
  private readonly logger = new Logger(AbilityService.name);

  constructor(
    private readonly redis: RedisService,
    @Inject(ACCESS_STORE) private readonly store: AccessStore,
  ) {}

  /** Effective permission codes + scope for a user, from cache or rebuilt from the DB. */
  async get(userId: string): Promise<Ability> {
    const key = abilityCacheKey(userId);
    try {
      const cached = await this.redis.client.get(key);
      if (cached) return JSON.parse(cached) as Ability;
    } catch (error) {
      this.logger.warn(`ability cache read failed: ${(error as Error).message}`);
    }

    const ability = await this.rebuild(userId);
    await this.writeCache(userId, ability);
    return ability;
  }

  /** Called after any role/permission change so the next request rebuilds it. */
  async invalidate(userId: string): Promise<void> {
    try {
      await this.redis.client.del(abilityCacheKey(userId));
    } catch (error) {
      this.logger.warn(`ability cache delete failed: ${(error as Error).message}`);
    }
  }

  /** Rebuild ability and persist it onto the user row without bumping the token. */
  async syncDenormalized(userId: string): Promise<Ability> {
    await this.invalidate(userId);
    const ability = await this.rebuild(userId);
    await this.store.persistDenormalizedAbility(userId, ability);
    await this.writeCache(userId, ability);
    return ability;
  }

  /** Invalidate cache, bump token_version, persist denormalized ability onto the user row. */
  async invalidateAndBump(userId: string): Promise<Ability> {
    const ability = await this.syncDenormalized(userId);
    await this.store.bumpUserTokenVersion(userId);
    return ability;
  }

  async invalidateOrganization(organizationId: string): Promise<void> {
    const userIds = await this.store.bumpOrganizationTokenVersions(organizationId);
    await Promise.all(userIds.map((userId) => this.invalidate(userId)));
  }

  planFeatureKeys(organizationId: string): Promise<string[]> {
    return this.store.findPlanFeatureKeys(organizationId);
  }

  private async rebuild(userId: string): Promise<Ability> {
    const user = await this.store.findUserById(userId);
    if (!user) return { permissions: [], scope: 'ORG', schoolIds: [] };

    const assignments = await this.store.findAbilityAssignments(userId);

    const now = Date.now();
    const live = assignments.filter((row) => {
      if (row.validFrom && row.validFrom.getTime() > now) return false;
      if (row.validUntil && row.validUntil.getTime() <= now) return false;
      return true;
    });

    if (live.length === 0) {
      return {
        permissions: user.permissions ?? [],
        scope: (user.scope as UserScope) ?? 'ORG',
        schoolIds: user.schoolIds ?? [],
      };
    }

    const codes = new Set<string>();
    for (const row of live) {
      for (const code of row.permissionCodes) codes.add(code);
    }

    const catalogue = codes.size ? await this.store.findPermissionsByCodes([...codes]) : [];
    const featureKeys = await this.planFeatureKeys(user.organizationId);
    const org = await this.store.findOrganizationById(user.organizationId);
    const industry = org?.industry ?? 'SCHOOL';
    const enabledModules = org?.enabledModules?.length ? org.enabledModules : modulesForIndustry(industry);
    const allowed = filterPermissionsByIndustry(
      filterPermissionsByPlan(catalogue, featureKeys),
      enabledModules,
    ).map((p) => p.code);

    const orgScoped = live.some((row) => row.scope === 'ORG');
    const schoolIds = orgScoped
      ? []
      : [...new Set(live.flatMap((row) => row.schoolIds))];

    return {
      permissions: allowed,
      scope: orgScoped ? 'ORG' : 'SCHOOL',
      schoolIds,
    };
  }

  private async writeCache(userId: string, ability: Ability): Promise<void> {
    try {
      await this.redis.client.set(abilityCacheKey(userId), JSON.stringify(ability), 'EX', CACHE_TTL_SECONDS);
    } catch (error) {
      this.logger.warn(`ability cache write failed: ${(error as Error).message}`);
    }
  }
}
