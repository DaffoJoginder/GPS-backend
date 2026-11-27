import { IsBooleanString, IsOptional } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto.js';

export class ListNotificationsDto extends PaginationQueryDto {
  @IsOptional() @IsBooleanString()
  unreadOnly?: string;
}
