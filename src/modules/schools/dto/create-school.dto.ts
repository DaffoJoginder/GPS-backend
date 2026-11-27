import { Type } from 'class-transformer';
import {
  IsLatitude,
  IsLongitude,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  ValidateNested,
} from 'class-validator';
import { SCHOOL_CODE_PATTERN, IANA_TIMEZONE_PATTERN } from '../../../common/constants/school.constants.js';
import { SchoolContactsDto } from './school-contacts.dto.js';
import { SchoolSettingsDto } from './school-settings.dto.js';

export class CreateSchoolDto {
  @IsString() @IsNotEmpty()
  name!: string;

  @Matches(SCHOOL_CODE_PATTERN, { message: 'code must be 2-20 letters, digits, - or _' })
  code!: string;

  @IsOptional() @IsString()
  board?: string;

  @IsString() @IsNotEmpty()
  address!: string;

  /** SCH-02 — required before routes can be created for the school (business rule). */
  @IsOptional() @IsLatitude()
  latitude?: number;

  @IsOptional() @IsLongitude()
  longitude?: number;

  @Matches(IANA_TIMEZONE_PATTERN, { message: 'timezone must be an IANA zone, e.g. Asia/Kolkata' })
  timezone!: string;

  @IsOptional() @ValidateNested()
  @Type(() => SchoolContactsDto)
  contacts?: SchoolContactsDto;

  @IsOptional() @ValidateNested()
  @Type(() => SchoolSettingsDto)
  settings?: SchoolSettingsDto;
}
