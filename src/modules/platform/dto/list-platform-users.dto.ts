import { IsIn, IsOptional } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto.js';
import { PLATFORM_USER_ROLES, type PlatformUserRole } from '../../../common/constants/platform.constants.js';

export class ListPlatformUsersDto extends PaginationQueryDto {
  @IsOptional() @IsIn(PLATFORM_USER_ROLES)
  role?: PlatformUserRole;

  @IsOptional() @IsIn(['ACTIVE', 'INACTIVE'])
  status?: 'ACTIVE' | 'INACTIVE';
}
