import { IsIn, IsOptional, IsUUID } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto.js';

export class ListUsersDto extends PaginationQueryDto {
  @IsOptional() @IsUUID()
  roleId?: string;

  @IsOptional() @IsUUID()
  schoolId?: string;

  @IsOptional() @IsIn(['ACTIVE', 'INACTIVE', 'INVITED'])
  status?: 'ACTIVE' | 'INACTIVE' | 'INVITED';
}
