import { IsIn, IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { NOTIFICATION_CHANNELS, NOTIFICATION_EVENT_CODES } from '../../../common/constants/notification.constants.js';

export class CreateNotificationTemplateDto {
  @IsIn(NOTIFICATION_EVENT_CODES)
  eventCode!: (typeof NOTIFICATION_EVENT_CODES)[number];

  @IsIn(NOTIFICATION_CHANNELS)
  channel!: (typeof NOTIFICATION_CHANNELS)[number];

  /** BCP-47-ish, e.g. "en", "hi". */
  @IsString() @IsNotEmpty()
  language!: string;

  @IsString() @IsNotEmpty()
  body!: string;

  /** Required when channel is SMS (DLT registration). */
  @IsOptional() @IsString()
  dltTemplateId?: string;
}
