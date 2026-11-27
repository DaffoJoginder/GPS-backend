import { IsNotEmpty, IsOptional, IsString, MinLength } from 'class-validator';

export class LoginDto {
  /** Email or phone — the tenant login accepts either. */
  @IsString() @IsNotEmpty()
  identifier!: string;

  @IsString() @MinLength(8)
  password!: string;

  /** Resolved from the subdomain when absent (AUTH-09). */
  @IsOptional() @IsString()
  orgSlug?: string;
}
