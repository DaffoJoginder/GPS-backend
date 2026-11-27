import { IsBoolean, IsIn, IsNotEmpty, IsOptional, IsString, Matches } from 'class-validator';

/**
 * STU-03/04 — identified by phone within the org: an existing parent user is
 * reused, not duplicated, so two siblings sharing a phone share one guardian.
 */
export class LinkGuardianDto {
  @Matches(/^\+?[1-9]\d{7,14}$/, { message: 'phone must be in E.164 format' })
  phone!: string;

  @IsString() @IsNotEmpty()
  name!: string;

  @IsIn(['FATHER', 'MOTHER', 'GUARDIAN', 'OTHER'])
  relation!: 'FATHER' | 'MOTHER' | 'GUARDIAN' | 'OTHER';

  @IsOptional() @IsBoolean()
  isPrimary?: boolean;

  @IsOptional() @IsBoolean()
  receivesAlerts?: boolean;
}
