import { ArrayMinSize, IsArray, IsIn, IsISO8601, IsOptional, IsUUID, ValidateIf } from 'class-validator';
import { ROLE_SCOPES, type RoleScope } from '../../../common/constants/rbac.constants.js';

/** One role, at one scope, for RBAC-06/07 (a user can hold several of these). */
export class RoleAssignmentDto {
  @IsUUID()
  roleId!: string;

  @IsIn(ROLE_SCOPES)
  scope!: RoleScope;

  @ValidateIf((dto: RoleAssignmentDto) => dto.scope === 'SCHOOL')
  @IsArray() @ArrayMinSize(1) @IsUUID(undefined, { each: true })
  schoolIds?: string[];

  /** RBAC-09 (P2) — temporary access. */
  @IsOptional() @IsISO8601()
  validFrom?: string;

  @IsOptional() @IsISO8601()
  validUntil?: string;
}
