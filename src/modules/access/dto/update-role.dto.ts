import { IsArray, IsOptional, IsString } from 'class-validator';

export class UpdateRoleDto {
  @IsOptional() @IsString()
  name?: string;

  @IsOptional() @IsArray() @IsString({ each: true })
  permissionCodes?: string[];
}
