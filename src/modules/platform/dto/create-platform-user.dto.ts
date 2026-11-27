import { IsEmail, IsIn, IsNotEmpty, IsString } from 'class-validator';
import { PLATFORM_USER_ROLES, type PlatformUserRole } from '../../../common/constants/platform.constants.js';

export class CreatePlatformUserDto {
  @IsString() @IsNotEmpty()
  name!: string;

  @IsEmail()
  email!: string;

  /** Finance/Ops sub-roles are P2; the shape is accepted now so the UI doesn't need a later migration. */
  @IsIn(PLATFORM_USER_ROLES)
  role!: PlatformUserRole;
}
