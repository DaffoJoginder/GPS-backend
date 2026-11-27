import { IsIn, IsISO8601, IsOptional, IsUUID } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto.js';
import { ALERT_SEVERITIES, ALERT_TYPES } from '../../../common/constants/alert.constants.js';

export class ListAlertsDto extends PaginationQueryDto {
  @IsOptional() @IsIn(ALERT_TYPES)
  type?: (typeof ALERT_TYPES)[number];

  @IsOptional() @IsIn(ALERT_SEVERITIES)
  severity?: (typeof ALERT_SEVERITIES)[number];

  @IsOptional() @IsIn(['OPEN', 'ACKNOWLEDGED', 'RESOLVED'])
  status?: 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED';

  @IsOptional() @IsUUID()
  vehicleId?: string;

  @IsOptional() @IsISO8601()
  date?: string;
}
