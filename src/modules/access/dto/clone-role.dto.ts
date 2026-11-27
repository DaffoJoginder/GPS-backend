import { IsNotEmpty, IsString } from 'class-validator';

/** RBAC-03 — clone a system or custom role under a new name. */
export class CloneRoleDto {
  @IsString() @IsNotEmpty()
  name!: string;
}
