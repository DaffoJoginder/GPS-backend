import { Inject, Injectable, Logger } from '@nestjs/common';
import { CATALOGUE_PLANS } from '../../../common/constants/billing.constants.js';
import { logSeed } from '../../../common/utils/dev-log.util.js';
import { BILLING_STORE, type BillingStore } from '../persistence/billing.store.js';

@Injectable()
export class BillingBootstrapService {
  private readonly logger = new Logger(BillingBootstrapService.name);

  constructor(@Inject(BILLING_STORE) private readonly store: BillingStore) {}

  async applySchema() {
    await this.ensureCatalogue();
  }

  private async ensureCatalogue() {
    for (const spec of CATALOGUE_PLANS) {
      const created = await this.store.ensureCataloguePlan({
        name: spec.name,
        industry: spec.industry,
        limits: { ...spec.limits },
        featureKeys: [...spec.featureKeys],
      });
      if (created) logSeed(this.logger, `Seeded ${spec.name} plan`);
    }
  }
}
