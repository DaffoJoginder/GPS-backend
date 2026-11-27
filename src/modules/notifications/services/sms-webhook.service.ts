import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NotificationErrorCodes } from '../../../common/constants/error-codes.js';
import { AppError } from '../../../common/errors/app.error.js';
import { NOTIFICATIONS_STORE, type NotificationsStore } from '../persistence/notifications.store.js';

/** NOT-05 — delivery tracking (sent/delivered/failed) via provider webhooks. */
@Injectable()
export class SmsWebhookService {
  constructor(
    private readonly config: ConfigService,
    @Inject(NOTIFICATIONS_STORE) private readonly store: NotificationsStore,
  ) {}

  async handle(_provider: string, payload: unknown, signature?: string) {
    const secret = this.config.get<string>('sms.webhookSecret') || process.env.SMS_WEBHOOK_SECRET;
    if (secret && signature !== secret) {
      throw AppError.unauthorized(NotificationErrorCodes.WEBHOOK_SIGNATURE_INVALID, 'Invalid webhook signature');
    }
    const body = (payload ?? {}) as { messageId?: string; status?: string };
    if (!body.messageId) return { ok: true };
    const row = await this.store.findNotificationByProviderMessageId(body.messageId);
    if (!row) return { ok: true };
    const status = (body.status ?? '').toLowerCase();
    if (status === 'delivered') row.status = 'DELIVERED';
    if (status === 'failed' || status === 'undelivered') row.status = 'FAILED';
    await this.store.updateNotificationStatus(row.id, row.status);
    return { ok: true, id: row.id, status: row.status };
  }
}
