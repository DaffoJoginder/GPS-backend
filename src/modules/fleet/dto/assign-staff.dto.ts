import { Type } from 'class-transformer';
import { ArrayMinSize, IsArray, IsIn, IsISO8601, IsOptional, IsUUID, ValidateNested } from 'class-validator';

export class VehicleStaffAssignmentDto {
  @IsUUID()
  staffUserId!: string;

  @IsIn(['PRIMARY', 'BACKUP'])
  role!: 'PRIMARY' | 'BACKUP';

  @IsISO8601()
  validFrom!: string;

  @IsOptional() @IsISO8601()
  validTo?: string;
}

/** PUT /vehicles/:id/staff — replaces the full assignment set. */
export class AssignVehicleStaffDto {
  @IsArray() @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => VehicleStaffAssignmentDto)
  assignments!: VehicleStaffAssignmentDto[];
}
