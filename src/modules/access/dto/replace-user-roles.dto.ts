import { Type } from 'class-transformer';
import { ArrayMinSize, IsArray, ValidateNested } from 'class-validator';
import { RoleAssignmentDto } from './role-assignment.dto.js';

/** PUT /users/:id/roles — replaces the full set (RBAC-06, RBAC-07: multiple roles per user). */
export class ReplaceUserRolesDto {
  @IsArray() @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => RoleAssignmentDto)
  roleAssignments!: RoleAssignmentDto[];
}
