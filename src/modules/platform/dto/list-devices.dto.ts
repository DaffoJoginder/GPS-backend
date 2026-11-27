import { IsIn, IsOptional, IsUUID } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto.js';
import { DEVICE_PROTOCOLS, DEVICE_STATUSES } from '../../../common/constants/platform.constants.js';

export class ListDevicesDto extends PaginationQueryDto {
  @IsOptional() @IsIn(DEVICE_STATUSES)
  status?: (typeof DEVICE_STATUSES)[number];

  @IsOptional() @IsIn(DEVICE_PROTOCOLS)
  protocol?: (typeof DEVICE_PROTOCOLS)[number];

  @IsOptional() @IsUUID()
  organizationId?: string;
}
