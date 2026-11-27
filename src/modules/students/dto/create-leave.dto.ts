import { IsIn, IsISO8601, IsOptional, IsString } from 'class-validator';

/** STU-07 (P2) — "not taking the vehicle today", by parent or school. */
export class CreateLeaveDto {
  @IsISO8601()
  date!: string;

  @IsIn(['PICKUP', 'DROP', 'BOTH'])
  direction!: 'PICKUP' | 'DROP' | 'BOTH';

  @IsOptional() @IsString()
  reason?: string;
}
