import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { DEFAULT_COOLDOWN_SECONDS, DEFAULT_SEVERITY, type AlertType } from '../../../common/constants/alert.constants.js';
import { DEFAULT_CHANNELS } from '../../../common/constants/notification.constants.js';
import { logSeed } from '../../../common/utils/dev-log.util.js';
import { ALERTS_STORE, type AlertsStore } from '../persistence/alerts.store.js';

const DEFAULT_RULES: {
  type: AlertType;
  thresholdValue: number | null;
  thresholdDurationSeconds: number | null;
  notifyParents: boolean;
}[] = [
  { type: 'OVERSPEED', thresholdValue: 40, thresholdDurationSeconds: 15, notifyParents: true },
  { type: 'SOS', thresholdValue: null, thresholdDurationSeconds: null, notifyParents: true },
  { type: 'DEVICE_OFFLINE', thresholdValue: 10, thresholdDurationSeconds: 1800, notifyParents: false },
  { type: 'POWER_CUT', thresholdValue: null, thresholdDurationSeconds: null, notifyParents: false },
  { type: 'LOW_BATTERY', thresholdValue: 37, thresholdDurationSeconds: null, notifyParents: false },
  { type: 'TAMPER', thresholdValue: null, thresholdDurationSeconds: null, notifyParents: false },
];

@Injectable()
export class AlertsBootstrapService implements OnModuleInit {
  private readonly logger = new Logger(AlertsBootstrapService.name);

  constructor(@Inject(ALERTS_STORE) private readonly store: AlertsStore) {}

  async onModuleInit() {
    const recipientRoleIds = await this.store.findSystemRoleIdsByNames([
      'Org Admin',
      'School Admin',
      'Transport Manager',
    ]);

    const orgIds = await this.store.findAllOrganizationIds();
    for (const orgId of orgIds) {
      for (const def of DEFAULT_RULES) {
        const existing = await this.store.findOrgWideRule(orgId, def.type);
        const channels =
          DEFAULT_SEVERITY[def.type] === 'CRITICAL'
            ? [...DEFAULT_CHANNELS.ALERT_CRITICAL]
            : [...DEFAULT_CHANNELS.ALERT_WARNING];
        if (existing) {
          const onlyInbox = existing.channels.length === 1 && existing.channels[0] === 'IN_APP';
          if (onlyInbox) {
            await this.store.updateRuleChannels(existing.id, channels);
          }
          continue;
        }
        await this.store.insertOrgWideRule({
          organizationId: orgId,
          type: def.type,
          thresholdValue: def.thresholdValue,
          thresholdDurationSeconds: def.thresholdDurationSeconds,
          cooldownSeconds: DEFAULT_COOLDOWN_SECONDS,
          severity: DEFAULT_SEVERITY[def.type],
          recipientRoleIds,
          channels,
          notifyParents: def.notifyParents,
        });
      }
    }
    logSeed(this.logger, `Seeded default alert rules for ${orgIds.length} org(s)`);
  }
}
