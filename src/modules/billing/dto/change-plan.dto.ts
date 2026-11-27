import { IsIn, IsUUID } from 'class-validator';
import { SUBSCRIPTION_CYCLES, type SubscriptionCycle } from '../../../common/constants/platform.constants.js';

/** BIL-08 (P2) — upgrade immediate with proration; downgrade at period end. */
export class ChangePlanDto {
  @IsUUID()
  planId!: string;

  @IsIn(SUBSCRIPTION_CYCLES)
  cycle!: SubscriptionCycle;
}
