import { IsIn, IsISO8601, IsOptional, IsUUID } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto.js';

export const TRIP_STATUSES = [
  'SCHEDULED',
  'IN_PROGRESS',
  'COMPLETED',
  'MISSED',
  'CANCELLED',
] as const;
export type TripStatus = (typeof TRIP_STATUSES)[number];

export class ListTripsDto extends PaginationQueryDto {
  @IsOptional() @IsISO8601()
  date?: string;

  @IsOptional() @IsUUID()
  schoolId?: string;

  @IsOptional() @IsIn(TRIP_STATUSES)
  status?: (typeof TRIP_STATUSES)[number];
}
