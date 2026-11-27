import { IsInt, IsOptional, IsString, Max, Min, MinLength } from 'class-validator';
import { IMPERSONATION_MAX_MINUTES } from '../../../common/constants/platform.constants.js';

/** PLT-11 (P2) — time-boxed, banner, audited. */
export class ImpersonateDto {
  @IsString() @MinLength(3)
  reason!: string;

  @IsOptional() @IsInt() @Min(1) @Max(IMPERSONATION_MAX_MINUTES)
  minutes?: number;
}
