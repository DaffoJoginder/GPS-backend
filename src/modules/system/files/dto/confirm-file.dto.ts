import { IsUUID } from 'class-validator';

export class ConfirmFileDto {
  @IsUUID()
  fileId!: string;
}
