import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';

@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  readonly client: Redis;

  constructor(config: ConfigService) {
    this.client = new Redis({
      host: config.get<string>('redis.host'),
      port: config.get<number>('redis.port'),
      password: config.get<string>('redis.password') || undefined,
      keyPrefix: config.get<string>('redis.keyPrefix'),
      maxRetriesPerRequest: 1,
      lazyConnect: true,
    });

    this.client.connect().catch((error: Error) => {
      this.logger.warn(`Valkey unavailable: ${error.message}`);
    });
  }

  async onModuleDestroy() {
    this.client.disconnect();
  }

  /** Increment a counter and set TTL only on the first increment. */
  async incrWithTtl(key: string, ttlSeconds: number): Promise<number> {
    const count = await this.client.incr(key);
    if (count === 1) await this.client.expire(key, ttlSeconds);
    return count;
  }
}
