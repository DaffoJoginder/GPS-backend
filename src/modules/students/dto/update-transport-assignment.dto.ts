import { IsISO8601, IsOptional, IsUUID } from 'class-validator';

/** PUT /students/:id/transport — replaces the current assignment; the old one is closed (valid_to). */
export class UpdateTransportAssignmentDto {
  @IsUUID()
  pickupRouteId!: string;

  @IsUUID()
  pickupStopId!: string;

  @IsUUID()
  dropRouteId!: string;

  @IsUUID()
  dropStopId!: string;

  @IsISO8601()
  validFrom!: string;

  @IsOptional() @IsISO8601()
  validTo?: string;
}
