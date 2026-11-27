import { IsIn, IsOptional } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto.js';

export class ListStaffDto extends PaginationQueryDto {
  @IsOptional() @IsIn(['DRIVER', 'ATTENDANT'])
  role?: 'DRIVER' | 'ATTENDANT';
}
