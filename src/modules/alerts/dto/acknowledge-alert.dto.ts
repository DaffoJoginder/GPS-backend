import { IsOptional, IsString } from 'class-validator';

export class AcknowledgeAlertDto {
  @IsOptional() @IsString()
  note?: string;
}
