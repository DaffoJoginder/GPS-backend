import { Inject, Injectable, NotImplementedException } from '@nestjs/common';
import { RbacErrorCodes } from '../../../common/constants/error-codes.js';
import { paginate } from '../../../common/dto/pagination.dto.js';
import { AppError } from '../../../common/errors/app.error.js';
import type { AuthenticatedUser } from '../../../common/types/authenticated-user.js';
import type { CreateAlertRuleDto } from '../dto/create-alert-rule.dto.js';
import type { UpdateAlertRuleDto } from '../dto/update-alert-rule.dto.js';
import { ALERTS_STORE, type AlertsStore } from '../persistence/alerts.store.js';

/** ALR-08 writes are P2. List is real so the settings page can show seeded defaults. */
@Injectable()
export class AlertRulesService {
  constructor(@Inject(ALERTS_STORE) private readonly store: AlertsStore) {}

  async list(actor: AuthenticatedUser) {
    const orgId = actor.organizationId;
    if (!orgId) throw AppError.forbidden(RbacErrorCodes.TENANT_ONLY, 'Tenant access only');
    const rows = await this.store.listRulesForOrg(orgId);
    return paginate(
      rows.map((row) => ({
        id: row.id,
        type: row.type,
        schoolId: row.schoolId,
        thresholdValue: row.thresholdValue,
        thresholdDurationSeconds: row.thresholdDurationSeconds,
        cooldownSeconds: row.cooldownSeconds,
        severity: row.severity,
        recipientRoleIds: row.recipientRoleIds,
        channels: row.channels,
        notifyParents: row.notifyParents,
        enabled: row.enabled,
      })),
      rows.length,
      { page: 1, limit: 100 },
    );
  }

  create(_dto: CreateAlertRuleDto): Promise<unknown> {
    throw new NotImplementedException('ALR-08');
  }

  update(_id: string, _dto: UpdateAlertRuleDto): Promise<unknown> {
    throw new NotImplementedException('ALR-08');
  }

  remove(_id: string): Promise<void> {
    throw new NotImplementedException('ALR-08');
  }
}
