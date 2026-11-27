import { IsIn, IsInt, IsLatitude, IsLongitude, IsNotEmpty, IsString, Min } from 'class-validator';

/** TRN-10 (P2) — circular zones for MVP; polygon support is a later iteration. */
export class CreateGeofenceDto {
  @IsString() @IsNotEmpty()
  name!: string;

  @IsIn(['SCHOOL', 'DEPOT', 'RESTRICTED'])
  type!: 'SCHOOL' | 'DEPOT' | 'RESTRICTED';

  @IsLatitude()
  latitude!: number;

  @IsLongitude()
  longitude!: number;

  @IsInt() @Min(10)
  radiusMeters!: number;
}
