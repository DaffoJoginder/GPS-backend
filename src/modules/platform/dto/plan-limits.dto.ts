import { IsInt, Min } from 'class-validator';

/** PLT-04 — the numeric ceilings a plan grants a tenant. */
export class PlanLimitsDto {
  @IsInt() @Min(0)
  schools!: number;

  @IsInt() @Min(0)
  vehicles!: number;

  @IsInt() @Min(0)
  students!: number;

  @IsInt() @Min(0)
  users!: number;

  @IsInt() @Min(0)
  smsCredits!: number;

  /** Telemetry/audit retention window, in days. */
  @IsInt() @Min(1)
  retentionDays!: number;
}
