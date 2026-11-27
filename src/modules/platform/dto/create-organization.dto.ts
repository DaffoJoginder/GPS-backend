import { IsEmail, IsIn, IsNotEmpty, IsOptional, IsString, IsUUID, Matches } from 'class-validator';
import { INDUSTRIES } from '../../../common/constants/industry.constants.js';
import { ORG_SLUG_PATTERN } from '../../../common/constants/platform.constants.js';

/**
 * PLT-01. Creating an org also provisions, in one transaction: a trial
 * subscription, the Org Admin user (INVITED), default notification templates
 * and default alert rules.
 */
export class CreateOrganizationDto {
  @IsString() @IsNotEmpty()
  name!: string;

  @IsString() @Matches(ORG_SLUG_PATTERN, {
    message: 'slug must be 3-30 lowercase letters, digits or hyphens',
  })
  slug!: string;

  @IsEmail()
  contactEmail!: string;

  @IsOptional() @IsString()
  contactPhone?: string;

  @IsUUID()
  planId!: string;

  @IsString() @IsNotEmpty()
  adminName!: string;

  @IsEmail()
  adminEmail!: string;

  @IsOptional() @IsString()
  adminPhone?: string;

  @IsOptional() @IsIn(INDUSTRIES)
  industry?: (typeof INDUSTRIES)[number];
}
