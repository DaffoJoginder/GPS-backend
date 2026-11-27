import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  DEFAULT_CHANNELS,
  DEFAULT_LANGUAGE,
  type NotificationChannel,
  type NotificationEventCode,
} from '../../../common/constants/notification.constants.js';
import { hasSmsCredits, resolveChannelOnSmsExhausted } from '../utils/sms-credit.util.js';
import { renderTemplate } from '../utils/template-render.util.js';
import { resolveTemplate } from '../utils/template-resolution.util.js';
import {
  NOTIFICATIONS_STORE,
  type NotificationsOrg,
  type NotificationsRow,
  type NotificationsStore,
  type NotificationsUser,
} from '../persistence/notifications.store.js';
import { NotificationQueueService } from './notification-queue.service.js';

export interface DispatchInput {
  organizationId: string;
  eventCode: NotificationEventCode;
  userIds: string[];
  variables: Record<string, string | number>;
  alertId?: string | null;
  channels?: NotificationChannel[];
}

@Injectable()
export class NotificationDispatcherService {
  private readonly logger = new Logger(NotificationDispatcherService.name);

  constructor(
    private readonly queue: NotificationQueueService,
    @Inject(NOTIFICATIONS_STORE) private readonly store: NotificationsStore,
  ) {}

  async dispatch(input: DispatchInput) {
    if (!input.userIds.length) return [];
    const org = await this.store.findOrganization(input.organizationId);
    if (!org) return [];

    let channels = [...(input.channels ?? DEFAULT_CHANNELS[input.eventCode])];
    if (channels.includes('SMS') && !hasSmsCredits(org.smsCreditsRemaining ?? 0)) {
      channels = resolveChannelOnSmsExhausted(channels) as NotificationChannel[];
      await this.warnAdmins(org);
    }
    if (!channels.includes('IN_APP')) channels.push('IN_APP');
    channels = [...new Set(channels.filter((c) => c !== 'WHATSAPP'))];

    const users = await this.store.findUsersByIds(input.userIds);
    const created: NotificationsRow[] = [];

    for (const user of users) {
      const language = user.preferredLanguage || DEFAULT_LANGUAGE;
      for (const channel of channels) {
        const row = await this.deliverOne({
          org,
          user,
          channel,
          language,
          input,
        });
        if (row) created.push(row);
      }
    }
    return created;
  }

  async userIdsForRoles(organizationId: string, roleNames: string[]) {
    return this.store.findUserIdsByRoleNames(organizationId, roleNames);
  }

  private async deliverOne(args: {
    org: NotificationsOrg;
    user: NotificationsUser;
    channel: NotificationChannel;
    language: string;
    input: DispatchInput;
  }) {
    const catalog = await this.store.findTemplatesForEventChannel(args.input.eventCode, args.channel, args.org.id);
    const template = resolveTemplate(catalog, args.input.eventCode, args.channel, args.language, DEFAULT_LANGUAGE);
    const body = template
      ? renderTemplate(template.body, args.input.variables)
      : `${args.input.eventCode}`;
    const title = String(args.input.variables.vehicle ?? args.input.eventCode);

    const inbox = args.channel === 'IN_APP';
    const row = await this.store.createNotification({
      organizationId: args.org.id,
      userId: args.user.id,
      alertId: args.input.alertId ?? null,
      eventCode: args.input.eventCode,
      channel: args.channel,
      title,
      body,
      status: inbox ? 'SENT' : 'QUEUED',
      language: args.language,
    });

    if (inbox) return row;

    await this.queue.enqueue({
      notificationId: row.id,
      organizationId: args.org.id,
      userId: args.user.id,
      channel: args.channel as 'PUSH' | 'SMS' | 'EMAIL',
      title,
      body,
      eventCode: args.input.eventCode,
      language: args.language,
      phone: args.user.phone,
      email: args.user.email,
      dltTemplateId: template?.dltTemplateId ?? null,
      attempt: 0,
    });
    return row;
  }

  private async warnAdmins(org: NotificationsOrg) {
    const adminIds = await this.userIdsForRoles(org.id, ['Org Admin']);
    for (const userId of adminIds) {
      await this.store.createNotification({
        organizationId: org.id,
        userId,
        eventCode: 'ALERT_WARNING',
        channel: 'IN_APP',
        title: 'SMS credits exhausted',
        body: 'Monthly SMS credits are exhausted. Messages fall back to push.',
        status: 'SENT',
        language: 'en',
      });
    }
    this.logger.warn(`SMS credits exhausted for org ${org.id}`);
  }
}
