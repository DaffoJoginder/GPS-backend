import { Type } from 'class-transformer';
import { IsBoolean, IsInt, IsOptional, IsPositive, ValidateNested } from 'class-validator';

export class NotificationDefaultsDto {
  @IsOptional() @IsBoolean()
  emailEnabled?: boolean;

  @IsOptional() @IsBoolean()
  smsEnabled?: boolean;

  @IsOptional() @IsBoolean()
  pushEnabled?: boolean;
}

export class SchoolSettingsDto {
  /** Overrides the organization default when set (SCH-03). */
  @IsOptional() @IsInt() @IsPositive()
  overspeedLimitKmh?: number;

  @IsOptional() @ValidateNested()
  @Type(() => NotificationDefaultsDto)
  notificationDefaults?: NotificationDefaultsDto;

  /** When true, parents see the driver's full phone (PAR-08). */
  @IsOptional() @IsBoolean()
  showDriverPhone?: boolean;
}
