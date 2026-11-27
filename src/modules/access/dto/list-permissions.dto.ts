import { IsOptional, IsString } from 'class-validator';

/** RBAC-01 — read-only catalogue, plan-filtered, grouped by module. */
export class ListPermissionsDto {
  @IsOptional() @IsString()
  module?: string;

  @IsOptional() @IsString()
  q?: string;
}
