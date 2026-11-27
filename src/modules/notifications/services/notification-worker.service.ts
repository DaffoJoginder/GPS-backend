import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { CircuitBreaker } from '../utils/circuit-breaker.util.js';
import {
  NOTIFICATIONS_STORE,
  type NotificationsRow,
  type NotificationsStore,
} from '../persistence/notifications.store.js';
import { NotificationProvidersService } from './notification-providers.service.js';
import { NotificationQueueService, type NotificationJob } from './notification-queue.service.js';

@Injectable()
export class NotificationWorkerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NotificationWorkerService.name);
  private readonly smsBreaker = new CircuitBreaker();
  private running = false;
  private loop: Promise<void> | null = null;

  constructor(
    private readonly queue: NotificationQueueService,
    private readonly providers: NotificationProvidersService,
    @Inject(NOTIFICATIONS_STORE) private readonly store: NotificationsStore,
  ) {}

  onModuleInit() {
    this.running = true;
    this.loop = this.readLoop();
    this.logger.log('Notification worker on notifications.jobs');
  }

  async onModuleDestroy() {
    this.running = false;
    await this.loop;
  }

  private async readLoop() {
    while (this.running) {
      try {
        const job = await this.queue.popReady(1);
        if (!job) continue;
        await this.handle(job);
      } catch (error) {
        if (!this.running) break;
        this.logger.warn(`worker: ${(error as Error).message}`);
        await new Promise((r) => setTimeout(r, 500));
      }
    }
  }

  private async handle(job: NotificationJob) {
    const row = await this.store.findNotificationById(job.notificationId);
    if (!row) return;

    if (job.channel === 'SMS' && (this.smsBreaker.isOpen || (await this.smsForcedDown()))) {
      this.logger.warn(`SMS circuit open — fallback PUSH for ${job.notificationId}`);
      await this.fallbackPush(job, row);
      return;
    }

    try {
      const sent = await this.providers.send(job);
      if (job.channel === 'SMS') {
        const spent = await this.store.debitSmsCredit(job.organizationId);
        if (!spent) {
          this.smsBreaker.fail();
          await this.fallbackPush(job, row);
          return;
        }
        this.smsBreaker.succeed();
      }
      await this.store.saveNotificationDelivery(row.id, {
        status: 'SENT',
        providerMessageId: sent.messageId,
        attempts: job.attempt + 1,
      });
    } catch (error) {
      this.logger.warn(`send ${job.channel} ${job.notificationId}: ${(error as Error).message}`);
      if (job.channel === 'SMS') {
        this.smsBreaker.fail();
        await this.fallbackPush(job, row);
        return;
      }
      const fate = await this.queue.retry(job);
      if (fate === 'dlq') {
        await this.store.saveNotificationDelivery(row.id, {
          status: 'FAILED',
          attempts: job.attempt + 1,
        });
      }
    }
  }

  private async fallbackPush(job: NotificationJob, row: NotificationsRow) {
    try {
      const sent = await this.providers.send({ ...job, channel: 'PUSH' });
      await this.store.saveNotificationDelivery(row.id, {
        channel: 'PUSH',
        status: 'SENT',
        providerMessageId: sent.messageId,
        attempts: job.attempt + 1,
        body: `${row.body} (SMS fallback → push)`,
      });
    } catch (error) {
      this.logger.warn(`fallback push failed: ${(error as Error).message}`);
      await this.store.saveNotificationDelivery(row.id, { status: 'FAILED' });
      await this.queue.retry({ ...job, channel: 'PUSH' });
    }
  }

  private async smsForcedDown() {
    const flag = await this.queue.client?.get('notify:sms:fail');
    return flag === '1';
  }
}
