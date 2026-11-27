import { Type } from 'class-transformer';
import { IsEmail, IsOptional, IsString, IsUrl, ValidateNested } from 'class-validator';
import { SchoolSettingsDto } from './school-settings.dto.js';

/** GET/PATCH /organization — profile, branding and org-level defaults (SCH-06). */
export class UpdateOrganizationProfileDto {
  @IsOptional() @IsString()
  name?: string;

  @IsOptional() @IsUrl()
  logoUrl?: string;

  @IsOptional() @IsEmail()
  contactEmail?: string;

  @IsOptional() @IsString()
  contactPhone?: string;

  @IsOptional() @ValidateNested()
  @Type(() => SchoolSettingsDto)
  defaultSettings?: SchoolSettingsDto;
}
