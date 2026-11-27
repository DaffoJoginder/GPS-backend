import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import type { NotificationChannel, NotificationEventCode } from '../../../common/constants/notification.constants.js';
import { logSeed } from '../../../common/utils/dev-log.util.js';
import { NOTIFICATIONS_STORE, type NotificationsStore } from '../persistence/notifications.store.js';

const SYSTEM: {
  eventCode: NotificationEventCode;
  channel: NotificationChannel;
  language: string;
  body: string;
  dltTemplateId?: string;
}[] = [
  { eventCode: 'TRIP_STARTED', channel: 'PUSH', language: 'en', body: '{{vehicle}} has started the trip toward {{stop}}' },
  { eventCode: 'TRIP_STARTED', channel: 'PUSH', language: 'hi', body: '{{vehicle}} ने यात्रा शुरू कर दी है ({{stop}})' },
  { eventCode: 'VEHICLE_NEAR_STOP', channel: 'PUSH', language: 'en', body: '{{vehicle}} is {{minutes}} min from {{stop}}' },
  { eventCode: 'VEHICLE_NEAR_STOP', channel: 'PUSH', language: 'hi', body: '{{vehicle}} अब {{minutes}} मिनट दूर है ({{stop}})' },
  { eventCode: 'VEHICLE_NEAR_STOP', channel: 'SMS', language: 'en', body: '{{vehicle}} is {{minutes}} min from {{stop}}', dltTemplateId: 'SYS-NEAR-EN' },
  { eventCode: 'VEHICLE_NEAR_STOP', channel: 'SMS', language: 'hi', body: '{{vehicle}} अब {{minutes}} मिनट दूर है', dltTemplateId: 'SYS-NEAR-HI' },
  { eventCode: 'VEHICLE_AT_STOP', channel: 'PUSH', language: 'en', body: '{{vehicle}} has arrived at {{stop}}' },
  { eventCode: 'VEHICLE_AT_STOP', channel: 'PUSH', language: 'hi', body: '{{vehicle}} {{stop}} पहुँच गया है' },
  { eventCode: 'REACHED_SCHOOL', channel: 'PUSH', language: 'en', body: '{{vehicle}} has reached school' },
  { eventCode: 'REACHED_SCHOOL', channel: 'PUSH', language: 'hi', body: '{{vehicle}} स्कूल पहुँच गया है' },
  { eventCode: 'STUDENT_BOARDED', channel: 'PUSH', language: 'en', body: '{{student}} boarded {{vehicle}}' },
  { eventCode: 'STUDENT_BOARDED', channel: 'PUSH', language: 'hi', body: '{{student}} ने {{vehicle}} में सवार हो गए' },
  { eventCode: 'STUDENT_ALIGHTED', channel: 'PUSH', language: 'en', body: '{{student}} alighted from {{vehicle}}' },
  { eventCode: 'STUDENT_ALIGHTED', channel: 'PUSH', language: 'hi', body: '{{student}} {{vehicle}} से उतर गए' },
  { eventCode: 'ALERT_CRITICAL', channel: 'IN_APP', language: 'en', body: 'CRITICAL · {{type}} — {{vehicle}}' },
  { eventCode: 'ALERT_CRITICAL', channel: 'PUSH', language: 'en', body: 'CRITICAL · {{type}} — {{vehicle}}' },
  { eventCode: 'ALERT_CRITICAL', channel: 'SMS', language: 'en', body: 'CRITICAL {{type}} {{vehicle}}', dltTemplateId: 'SYS-ALERT-EN' },
  { eventCode: 'ALERT_WARNING', channel: 'IN_APP', language: 'en', body: '{{severity}} · {{type}} — {{vehicle}}' },
  { eventCode: 'ALERT_WARNING', channel: 'PUSH', language: 'en', body: '{{severity}} · {{type}} — {{vehicle}}' },
  { eventCode: 'USER_INVITE', channel: 'EMAIL', language: 'en', body: 'You have been invited to Bus Tracking. Open {{link}}' },
  { eventCode: 'OTP', channel: 'SMS', language: 'en', body: 'Your OTP is {{code}}', dltTemplateId: 'SYS-OTP-EN' },
];

@Injectable()
export class NotificationsBootstrapService implements OnModuleInit {
  private readonly logger = new Logger(NotificationsBootstrapService.name);

  constructor(@Inject(NOTIFICATIONS_STORE) private readonly store: NotificationsStore) {}

  async onModuleInit() {
    await this.store.migrateLegacyEventCodes();
    for (const def of SYSTEM) {
      const existing = await this.store.findSystemTemplate(def.eventCode, def.channel, def.language);
      if (existing) continue;
      await this.store.createSystemTemplate({
        organizationId: null,
        isSystem: true,
        eventCode: def.eventCode,
        channel: def.channel,
        language: def.language,
        body: def.body,
        dltTemplateId: def.dltTemplateId ?? null,
      });
    }
    logSeed(this.logger, `Seeded ${SYSTEM.length} system notification templates`);
  }
}
