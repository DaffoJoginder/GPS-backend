import { PartialType } from '@nestjs/mapped-types';
import { IsIn, IsOptional } from 'class-validator';
import { CreatePlatformUserDto } from './create-platform-user.dto.js';

export class UpdatePlatformUserDto extends PartialType(CreatePlatformUserDto) {
  @IsOptional() @IsIn(['ACTIVE', 'INACTIVE'])
  status?: 'ACTIVE' | 'INACTIVE';
}
