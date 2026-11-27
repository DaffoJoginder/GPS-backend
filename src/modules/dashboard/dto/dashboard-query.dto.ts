import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';

export class DashboardSummaryQueryDto {
  @IsOptional()
  @IsUUID()
  schoolId?: string;
}

export class DashboardTrendsQueryDto {
  @IsOptional()
  @IsUUID()
  schoolId?: string;

  @IsOptional()
  @IsIn(['onTime', 'trips', 'alerts'])
  metric: 'onTime' | 'trips' | 'alerts' = 'onTime';

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(92)
  days = 7;
}
