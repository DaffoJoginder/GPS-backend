import { ArrayMinSize, IsArray, IsNotEmpty, IsString } from 'class-validator';

/** RBAC-03. Codes are validated against the live catalogue in RolesService, not here —
 * the set is plan-filtered and changes without a deploy. */
export class CreateRoleDto {
  @IsString() @IsNotEmpty()
  name!: string;

  @IsArray() @ArrayMinSize(1) @IsString({ each: true })
  permissionCodes!: string[];
}
