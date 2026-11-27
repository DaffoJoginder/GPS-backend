import { Inject, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { RedisService } from '../../../../common/redis/redis.service.js';
import { HEALTH_STORE, type HealthStore } from '../persistence/health.store.js';

@Injectable()
export class HealthService {
  constructor(
    @Inject(HEALTH_STORE) private readonly store: HealthStore,
    private readonly redis: RedisService,
  ) {}

  live() {
    return { status: 'ok' };
  }

  async ready() {
    const checks = { db: false, redis: false };
    try {
      await this.store.pingDatabase();
      checks.db = true;
    } catch {
      checks.db = false;
    }
    try {
      checks.redis = (await this.redis.client.ping()) === 'PONG';
    } catch {
      checks.redis = false;
    }
    if (!checks.db || !checks.redis) {
      throw new ServiceUnavailableException({ status: 'not_ready', checks });
    }
    return { status: 'ok', checks };
  }
}
