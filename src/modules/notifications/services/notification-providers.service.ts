import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NOTIFICATIONS_STORE, type NotificationsStore } from '../persistence/notifications.store.js';
import type { NotificationJob } from './notification-queue.service.js';

/** NOT-04 — console adapters (SMS_PROVIDER / MAIL_PROVIDER / FCM later). */
@Injectable()
export class NotificationProvidersService {
  private readonly logger = new Logger(NotificationProvidersService.name);

  constructor(
    private readonly config: ConfigService,
    @Inject(NOTIFICATIONS_STORE) private readonly store: NotificationsStore,
  ) {}

  async send(job: NotificationJob): Promise<{ messageId: string }> {
    if (job.channel === 'PUSH') return this.push(job);
    if (job.channel === 'SMS') return this.sms(job);
    return this.email(job);
  }

  private async push(job: NotificationJob) {
    const rows = await this.store.findPushTokensForUser(job.userId);
    if (!rows.length) {
      this.logger.log(`[PUSH] no token user=${job.userId} ${job.body}`);
      return { messageId: `push-none-${job.notificationId}` };
    }
    for (const row of rows) {
      if (row.token.startsWith('unregistered:')) {
        await this.store.deletePushTokenById(row.id);
        continue;
      }
      this.logger.log(`[PUSH] ${row.platform} ${row.token}: ${job.body}`);
    }
    return { messageId: `push-${job.notificationId}` };
  }

  private async sms(job: NotificationJob) {
    if (this.config.get<string>('sms.provider') === 'fail' || process.env.SMS_FORCE_FAIL === '1') {
      throw new Error('SMS provider outage');
    }
    const redisFail = process.env.SMS_FORCE_FAIL;
    if (redisFail === 'always') throw new Error('SMS provider outage');
    this.logger.log(`[SMS] ${job.phone ?? job.userId} dlt=${job.dltTemplateId ?? 'none'}: ${job.body}`);
    return { messageId: `sms-${job.notificationId}` };
  }

  private async email(job: NotificationJob) {
    this.logger.log(`[MAIL] ${job.email ?? job.userId}: ${job.body}`);
    return { messageId: `mail-${job.notificationId}` };
  }
}
