import { Injectable } from '@nestjs/common';
import { RedisService } from '../redis/redis.service.js';

/** Single-winner lock so repeatable jobs run once across API pods. */
@Injectable()
export class JobLockService {
  constructor(private readonly redis: RedisService) {}

  async acquire(name: string, slot: string, ttlSeconds: number): Promise<boolean> {
    const result = await this.redis.client.set(`job:${name}:${slot}`, '1', 'EX', ttlSeconds, 'NX');
    return result === 'OK';
  }
}
