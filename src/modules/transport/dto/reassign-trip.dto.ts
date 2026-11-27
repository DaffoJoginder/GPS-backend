import { IsOptional, IsUUID } from 'class-validator';

/** PATCH /trips/:id — vehicle breakdown: swap vehicle and/or driver for one trip (TRN-09). */
export class ReassignTripDto {
  @IsOptional() @IsUUID()
  vehicleId?: string;

  @IsOptional() @IsUUID()
  driverId?: string;

  @IsOptional() @IsUUID()
  attendantId?: string;
}
