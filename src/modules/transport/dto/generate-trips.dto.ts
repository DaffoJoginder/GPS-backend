import { IsISO8601, IsOptional, IsUUID } from 'class-validator';

export class GenerateTripsDto {
  @IsISO8601()
  date!: string;

  @IsOptional() @IsUUID()
  schoolId?: string;
}
