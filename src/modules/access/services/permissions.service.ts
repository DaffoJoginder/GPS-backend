import { Inject, Injectable } from '@nestjs/common';
import type { AuthenticatedUser } from '../../../common/types/authenticated-user.js';
import type { ListPermissionsDto } from '../dto/list-permissions.dto.js';
import { ACCESS_STORE, type AccessStore } from '../persistence/access.store.js';
import { filterPermissionsByIndustry } from '../utils/industry-module.util.js';
import { filterPermissionsByPlan } from '../utils/plan-feature.util.js';
import { AbilityService } from './ability.service.js';

/** RBAC-01 — seeded, read-only, grouped by module; hidden entries excluded per plan. */
@Injectable()
export class PermissionsService {
  constructor(
    @Inject(ACCESS_STORE) private readonly store: AccessStore,
    private readonly abilities: AbilityService,
  ) {}

  async catalogue(query: ListPermissionsDto, actor: AuthenticatedUser) {
    const rows = await this.store.listPermissionCatalogue({ module: query.module, q: query.q });
    const featureKeys = actor.organizationId ? await this.abilities.planFeatureKeys(actor.organizationId) : [];
    const visible = filterPermissionsByIndustry(
      filterPermissionsByPlan(rows, featureKeys),
      actor.enabledModules ?? [],
    );

    return {
      data: visible.map((row) => ({
        code: row.code,
        module: row.module,
        label: row.label,
        featureKey: row.featureKey,
      })),
    };
  }
}
