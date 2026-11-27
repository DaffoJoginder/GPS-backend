import { IsIn, IsISO8601, IsOptional, IsUUID } from 'class-validator';
import { SUBSCRIPTION_CYCLES, type SubscriptionCycle } from '../../../common/constants/platform.constants.js';

/** PLT-05 — manual subscription assignment. */
export class AssignSubscriptionDto {
  @IsUUID()
  planId!: string;

  @IsISO8601()
  startDate!: string;

  @IsOptional() @IsISO8601()
  endDate?: string;

  @IsIn(SUBSCRIPTION_CYCLES)
  cycle!: SubscriptionCycle;
}
