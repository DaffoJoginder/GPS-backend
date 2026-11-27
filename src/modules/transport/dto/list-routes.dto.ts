import { IsIn, IsOptional, IsUUID } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto.js';
import { ROUTE_DIRECTIONS, ROUTE_SHIFTS } from './create-route.dto.js';

export class ListRoutesDto extends PaginationQueryDto {
  @IsOptional() @IsUUID()
  schoolId?: string;

  @IsOptional() @IsIn(ROUTE_SHIFTS)
  shift?: (typeof ROUTE_SHIFTS)[number];

  @IsOptional() @IsIn(ROUTE_DIRECTIONS)
  direction?: (typeof ROUTE_DIRECTIONS)[number];
}
