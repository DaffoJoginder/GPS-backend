import { IsIn, IsOptional, IsString, IsUUID } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto.js';

export class ListStudentsDto extends PaginationQueryDto {
  @IsOptional() @IsUUID()
  schoolId?: string;

  @IsOptional() @IsUUID()
  siteId?: string;

  @IsOptional() @IsString()
  class?: string;

  @IsOptional() @IsUUID()
  routeId?: string;

  @IsOptional() @IsUUID()
  stopId?: string;

  @IsOptional() @IsIn(['ACTIVE', 'LEFT'])
  status?: 'ACTIVE' | 'LEFT';
}
