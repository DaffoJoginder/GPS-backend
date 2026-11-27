import { IsIn, IsOptional } from 'class-validator';

export class UpdateParentProfileDto {
  @IsOptional()
  @IsIn(['en', 'hi', 'ar'])
  preferredLanguage?: 'en' | 'hi' | 'ar';
}
