import { IsEmail, IsIn, IsISO8601, IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class CreateStaffDto {
  @IsString() @IsNotEmpty()
  name!: string;

  @IsOptional() @IsEmail()
  email?: string;

  @IsString() @IsNotEmpty()
  phone!: string;

  @IsIn(['DRIVER', 'ATTENDANT'])
  role!: 'DRIVER' | 'ATTENDANT';

  @IsOptional() @IsString()
  licenceNumber?: string;

  @IsOptional() @IsISO8601()
  licenceExpiry?: string;

  @IsISO8601()
  joiningDate!: string;

  @IsOptional() @IsString()
  emergencyContactName?: string;

  @IsOptional() @IsString()
  emergencyContactPhone?: string;
}
