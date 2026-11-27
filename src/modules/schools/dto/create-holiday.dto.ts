import { IsBoolean, IsISO8601, IsOptional, IsString } from 'class-validator';

/** SCH-07 (P2). */
export class CreateHolidayDto {
  @IsISO8601()
  date!: string;

  @IsOptional() @IsString()
  name?: string;

  @IsOptional() @IsBoolean()
  suspendsTransport?: boolean;
}
