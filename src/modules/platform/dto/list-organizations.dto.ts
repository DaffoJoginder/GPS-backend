import { IsIn, IsOptional } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto.js';
import { ORG_STATUSES } from '../../../common/constants/platform.constants.js';

export class ListOrganizationsDto extends PaginationQueryDto {
  @IsOptional() @IsIn(ORG_STATUSES)
  status?: (typeof ORG_STATUSES)[number];
}
