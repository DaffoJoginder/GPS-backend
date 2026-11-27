import { Module, OnModuleInit } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  AUTH_ENTITIES,
  BILLING_ENTITIES,
  FLEET_ENTITIES,
  PLATFORM_ENTITIES,
  STUDENT_ENTITIES,
} from '../../database/entities/index.js';
import { SchoolEntity } from '../../database/entities/school.entity.js';
import { BillingController } from './billing.controller.js';
import { PaymentWebhookController } from './payment-webhook.controller.js';
import { PlatformBillingController } from './platform-billing.controller.js';
import { BILLING_STORE } from './persistence/billing.store.js';
import { TypeOrmBillingStore } from './persistence/typeorm-billing.store.js';
import { BillingBootstrapService } from './services/billing-bootstrap.service.js';
import { BillingService } from './services/billing.service.js';
import { PlatformBillingService } from './services/platform-billing.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      ...AUTH_ENTITIES,
      ...PLATFORM_ENTITIES,
      ...BILLING_ENTITIES,
      ...FLEET_ENTITIES,
      ...STUDENT_ENTITIES,
      SchoolEntity,
    ]),
  ],
  controllers: [BillingController, PlatformBillingController, PaymentWebhookController],
  providers: [
    BillingService,
    PlatformBillingService,
    BillingBootstrapService,
    { provide: BILLING_STORE, useClass: TypeOrmBillingStore },
  ],
  exports: [BillingService],
})
export class BillingModule implements OnModuleInit {
  constructor(private readonly bootstrap: BillingBootstrapService) {}

  async onModuleInit() {
    await this.bootstrap.applySchema();
  }
}
