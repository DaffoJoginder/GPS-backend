import { IsNotEmpty, IsString, Length, Matches } from 'class-validator';

export class RequestOtpDto {
  @IsString() @Matches(/^\+?[1-9]\d{7,14}$/, { message: 'phone must be in E.164 format' })
  phone!: string;
}

export class VerifyOtpDto {
  @IsString() @Matches(/^\+?[1-9]\d{7,14}$/, { message: 'phone must be in E.164 format' })
  phone!: string;

  @IsString() @Length(6, 6)
  @IsNotEmpty()
  code!: string;
}
