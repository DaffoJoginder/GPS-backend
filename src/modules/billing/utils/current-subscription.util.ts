import { In, type Repository } from 'typeorm';
import { CURRENT_SUBSCRIPTION_STATUSES } from '../../../common/constants/billing.constants.js';
import { SubscriptionEntity } from '../../../database/entities/subscription.entity.js';

export function findCurrentSubscription(repo: Repository<SubscriptionEntity>, organizationId: string) {
  return repo.findOne({
    where: { organizationId, status: In([...CURRENT_SUBSCRIPTION_STATUSES]) },
    relations: ['plan'],
    order: { createdAt: 'DESC' },
  });
}
