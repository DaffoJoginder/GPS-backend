import { Type } from 'class-transformer';
import { IsArray, IsBoolean, IsNotEmpty, IsOptional, IsString, ValidateNested } from 'class-validator';
import { PlanLimitsDto } from './plan-limits.dto.js';

export class CreatePlanDto {
  @IsString() @IsNotEmpty()
  name!: string;

  @ValidateNested()
  @Type(() => PlanLimitsDto)
  limits!: PlanLimitsDto;

  /** e.g. ATTENDANCE, LIVE_TRACKING — gates permissions per RBAC-08. */
  @IsArray() @IsString({ each: true })
  featureKeys!: string[];

  @IsOptional() @IsBoolean()
  isActive?: boolean;
}
