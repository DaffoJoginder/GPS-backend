import { IsUUID } from 'class-validator';

export class InstallDeviceDto {
  @IsUUID()
  deviceId!: string;
}
