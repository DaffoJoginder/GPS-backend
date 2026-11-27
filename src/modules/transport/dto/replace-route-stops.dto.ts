import { Type } from 'class-transformer';
import { ArrayMinSize, IsArray, IsUUID, Matches, ValidateNested } from 'class-validator';

export class RouteStopDto {
  @IsUUID()
  stopId!: string;

  /** "HH:mm", 24h. */
  @Matches(/^([01]\d|2[0-3]):([0-5]\d)$/, { message: 'scheduledTime must be HH:mm' })
  scheduledTime!: string;
}

/** PUT /routes/:id/stops — order in the array IS the sequence (TRN-03). */
export class ReplaceRouteStopsDto {
  @IsArray() @ArrayMinSize(2)
  @ValidateNested({ each: true })
  @Type(() => RouteStopDto)
  stops!: RouteStopDto[];
}
