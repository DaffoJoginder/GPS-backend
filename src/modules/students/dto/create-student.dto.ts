import { IsIn, IsNotEmpty, IsOptional, IsString, IsUUID, IsUrl } from 'class-validator';

export class CreateStudentDto {
  @IsOptional() @IsString()
  admissionNo?: string;

  @IsString() @IsNotEmpty()
  firstName!: string;

  @IsOptional() @IsString()
  lastName?: string;

  @IsOptional() @IsString()
  class?: string;

  @IsOptional() @IsString()
  section?: string;

  @IsOptional() @IsUrl()
  photoUrl?: string;

  @IsOptional() @IsUUID()
  schoolId?: string;

  @IsOptional() @IsUUID()
  siteId?: string;

  @IsOptional() @IsIn(['ACTIVE', 'LEFT'])
  status?: 'ACTIVE' | 'LEFT';
}
