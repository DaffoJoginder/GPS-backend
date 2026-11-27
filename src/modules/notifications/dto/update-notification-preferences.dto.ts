import { Type } from 'class-transformer';
import { IsArray, IsIn, IsInt, IsOptional, Min, ValidateNested } from 'class-validator';
import { NOTIFICATION_CHANNELS, NOTIFICATION_EVENT_CODES } from '../../../common/constants/notification.constants.js';

class EventChannelPreference {
  @IsIn(NOTIFICATION_EVENT_CODES)
  eventCode!: (typeof NOTIFICATION_EVENT_CODES)[number];

  @IsArray() @IsIn(NOTIFICATION_CHANNELS, { each: true })
  channels!: (typeof NOTIFICATION_CHANNELS)[number][];
}

/** P2 — per-event, per-channel preferences + the "near stop" distance. */
export class UpdateNotificationPreferencesDto {
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => EventChannelPreference)
  events?: EventChannelPreference[];

  @IsOptional() @IsInt() @Min(50)
  nearStopDistanceMeters?: number;
}
