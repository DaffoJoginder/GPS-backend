import { IsIn, IsNotEmpty, IsString } from 'class-validator';

export class RegisterPushTokenDto {
  @IsString() @IsNotEmpty()
  token!: string;

  @IsIn(['WEB', 'IOS', 'ANDROID'])
  platform!: 'WEB' | 'IOS' | 'ANDROID';
}
