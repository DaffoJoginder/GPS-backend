import { IsIn, IsOptional, IsUUID } from 'class-validator';
import { SUBSCRIPTION_CYCLES, type SubscriptionCycle } from '../../../common/constants/platform.constants.js';

/** BIL-06 (P2) — Razorpay / Stripe checkout. */
export class CheckoutDto {
  @IsUUID()
  planId!: string;

  @IsIn(SUBSCRIPTION_CYCLES)
  cycle!: SubscriptionCycle;

  @IsOptional()
  @IsIn(['razorpay', 'stripe'])
  provider?: 'razorpay' | 'stripe';
}
