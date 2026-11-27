import { IsIn, IsOptional, IsUUID } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto.js';
import { VEHICLE_STATUSES, type VehicleStatus } from '../utils/vehicle-status.util.js';

export class ListVehiclesDto extends PaginationQueryDto {
  @IsOptional() @IsIn(VEHICLE_STATUSES)
  status?: VehicleStatus;

  @IsOptional() @IsUUID()
  schoolId?: string;
}
