import { IsInt, IsLatitude, IsLongitude, IsNotEmpty, IsOptional, IsString, IsUUID, Max, Min } from 'class-validator';
import { STOP_RADIUS_MAX_M, STOP_RADIUS_MIN_M } from '../utils/stop.util.js';

export class CreateStopDto {
  @IsString() @IsNotEmpty()
  name!: string;

  @IsOptional() @IsString()
  landmark?: string;

  @IsLatitude()
  latitude!: number;

  @IsLongitude()
  longitude!: number;

  @IsInt() @Min(STOP_RADIUS_MIN_M) @Max(STOP_RADIUS_MAX_M)
  radiusMeters!: number;

  @IsUUID()
  schoolId!: string;
}
