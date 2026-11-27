import { IsIn, IsInt, IsNotEmpty, IsOptional, IsPositive, IsString, IsUUID, Min } from 'class-validator';
import { VEHICLE_STATUSES, type VehicleStatus } from '../utils/vehicle-status.util.js';

export class CreateVehicleDto {
  @IsString() @IsNotEmpty()
  registrationNumber!: string;

  @IsOptional() @IsUUID()
  schoolId?: string;

  @IsString() @IsNotEmpty()
  type!: string;

  @IsOptional() @IsString()
  make?: string;

  @IsOptional() @IsString()
  model?: string;

  @IsOptional() @IsInt()
  year?: number;

  @IsInt() @IsPositive()
  seatingCapacity!: number;

  @IsOptional() @IsString()
  colour?: string;

  @IsOptional() @IsString()
  fuel?: string;

  @IsOptional() @IsInt() @Min(1)
  overspeedLimitKmh?: number;

  @IsOptional() @IsIn(VEHICLE_STATUSES)
  status?: VehicleStatus;
}
