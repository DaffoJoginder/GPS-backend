import { IsIn, IsOptional, IsString } from 'class-validator';
import { SUBSCRIPTION_STATUSES } from '../../../common/constants/billing.constants.js';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto.js';

export class ListSubscriptionsDto extends PaginationQueryDto {
  @IsOptional()
  @IsIn([...SUBSCRIPTION_STATUSES])
  status?: (typeof SUBSCRIPTION_STATUSES)[number];

  @IsOptional()
  @IsString()
  expiring?: string;
}
