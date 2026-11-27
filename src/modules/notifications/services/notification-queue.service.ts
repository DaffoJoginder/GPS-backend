import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';
import { backoffSeconds, shouldMoveToDlq } from '../utils/retry-backoff.util.js';

export const NOTIFY_QUEUE = 'notifications.jobs';
export const NOTIFY_DELAYED = 'notifications.delayed';
export const NOTIFY_DLQ = 'notifications.dlq';

export interface NotificationJob {
  notificationId: string;
  organizationId: string;
  userId: string;
  channel: 'PUSH' | 'SMS' | 'EMAIL';
  title: string;
  body: string;
  eventCode: string;
  language: string;
  phone?: string | null;
  email?: string | null;
  dltTemplateId?: string | null;
  attempt: number;
}

/** NOT-03 — Redis list + delayed zset + DLQ (BullMQ-equivalent semantics, existing ioredis). */
@Injectable()
export class NotificationQueueService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NotificationQueueService.name);
  private redis: Redis | null = null;

  constructor(private readonly config: ConfigService) {}

  onModuleInit() {
    this.redis = new Redis({
      host: this.config.get<string>('redis.host') ?? 'localhost',
      port: this.config.get<number>('redis.port') ?? 6379,
      password: this.config.get<string>('redis.password') || undefined,
      maxRetriesPerRequest: 1,
    });
  }

  onModuleDestroy() {
    this.redis?.disconnect();
  }

  get client() {
    return this.redis;
  }

  async enqueue(job: NotificationJob) {
    if (!this.redis) return;
    await this.redis.lpush(NOTIFY_QUEUE, JSON.stringify(job));
  }

  async retry(job: NotificationJob) {
    if (!this.redis) return;
    const next = { ...job, attempt: job.attempt + 1 };
    if (shouldMoveToDlq(next.attempt)) {
      await this.redis.lpush(NOTIFY_DLQ, JSON.stringify(next));
      this.logger.warn(`DLQ ${next.notificationId} ${next.channel} after ${next.attempt} attempts`);
      return 'dlq' as const;
    }
    const delay = backoffSeconds(job.attempt) * 1000;
    await this.redis.zadd(NOTIFY_DELAYED, Date.now() + delay, JSON.stringify(next));
    return 'delayed' as const;
  }

  async popReady(timeoutSec = 1): Promise<NotificationJob | null> {
    if (!this.redis) return null;
    await this.promoteDelayed();
    const res = await this.redis.brpop(NOTIFY_QUEUE, timeoutSec);
    if (!res) return null;
    return JSON.parse(res[1]) as NotificationJob;
  }

  private async promoteDelayed() {
    if (!this.redis) return;
    const due = await this.redis.zrangebyscore(NOTIFY_DELAYED, 0, Date.now());
    for (const raw of due) {
      await this.redis.zrem(NOTIFY_DELAYED, raw);
      await this.redis.lpush(NOTIFY_QUEUE, raw);
    }
  }
}
