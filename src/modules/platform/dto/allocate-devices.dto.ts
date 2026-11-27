import { ArrayMinSize, IsArray, IsUUID, Matches } from 'class-validator';
import { DEVICE_IMEI_PATTERN } from '../../../common/constants/platform.constants.js';

export class AllocateDevicesDto {
  @IsUUID()
  organizationId!: string;

  @IsArray() @ArrayMinSize(1)
  @Matches(DEVICE_IMEI_PATTERN, { each: true, message: 'each imei must be exactly 15 digits' })
  imeis!: string[];
}
