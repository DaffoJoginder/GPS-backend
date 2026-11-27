import { IsIn, IsOptional, IsString, Matches } from 'class-validator';
import { DEVICE_IMEI_PATTERN, DEVICE_PROTOCOLS } from '../../../common/constants/platform.constants.js';

export class CreateDeviceDto {
  @Matches(DEVICE_IMEI_PATTERN, { message: 'imei must be exactly 15 digits' })
  imei!: string;

  @IsOptional() @IsString()
  simNumber?: string;

  @IsIn(DEVICE_PROTOCOLS)
  protocol!: (typeof DEVICE_PROTOCOLS)[number];

  @IsString()
  model!: string;
}
