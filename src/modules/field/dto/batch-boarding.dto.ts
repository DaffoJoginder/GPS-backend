import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsDateString, IsIn, IsLatitude, IsLongitude, IsOptional, IsUUID, ValidateNested } from 'class-validator';

export class FieldBoardingMarkDto {
  @IsUUID()
  studentId!: string;

  @IsIn(['BOARDED', 'ALIGHTED', 'ABSENT'])
  event!: 'BOARDED' | 'ALIGHTED' | 'ABSENT';

  @IsOptional()
  @IsDateString()
  at?: string;

  @IsOptional()
  @IsLatitude()
  lat?: number;

  @IsOptional()
  @IsLongitude()
  lng?: number;

  @IsOptional()
  @IsUUID()
  stopId?: string;
}

export class BatchBoardingDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(80)
  @ValidateNested({ each: true })
  @Type(() => FieldBoardingMarkDto)
  marks!: FieldBoardingMarkDto[];
}
