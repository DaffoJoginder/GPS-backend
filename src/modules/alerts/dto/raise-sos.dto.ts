import { IsLatitude, IsLongitude, IsOptional, IsUUID } from 'class-validator';

/** POST /alerts/sos — app SOS from a driver or attendant. */
export class RaiseSosDto {
  @IsUUID()
  vehicleId!: string;

  @IsOptional() @IsUUID()
  tripId?: string;

  @IsOptional()
  @IsLatitude()
  latitude?: number;

  @IsOptional()
  @IsLongitude()
  longitude?: number;
}
