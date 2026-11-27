import { Type } from 'class-transformer';
import { IsLatitude, IsLongitude, IsOptional, IsUUID } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto.js';

export class ListStopsDto extends PaginationQueryDto {
  @IsOptional() @IsUUID()
  schoolId?: string;

  /** Map-view bounding box — all four required together. */
  @IsOptional() @Type(() => Number) @IsLatitude()
  minLat?: number;

  @IsOptional() @Type(() => Number) @IsLongitude()
  minLng?: number;

  @IsOptional() @Type(() => Number) @IsLatitude()
  maxLat?: number;

  @IsOptional() @Type(() => Number) @IsLongitude()
  maxLng?: number;
}
