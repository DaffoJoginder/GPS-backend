import { Type } from 'class-transformer';
import { ArrayMinSize, IsArray, IsISO8601, IsLatitude, IsLongitude, IsNumber, IsOptional, ValidateNested } from 'class-validator';

export class TripPositionSampleDto {
  @IsLatitude()
  latitude!: number;

  @IsLongitude()
  longitude!: number;

  @IsNumber()
  speedKmph!: number;

  @IsOptional() @IsISO8601()
  at?: string;
}

/** Internal/telemetry surface used to apply GPS samples to an in-progress trip (TRN-07). */
export class TrackTripPositionsDto {
  @IsArray() @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => TripPositionSampleDto)
  samples!: TripPositionSampleDto[];
}
