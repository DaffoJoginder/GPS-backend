import { IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsUUID, Min } from 'class-validator';
import { ALERT_SEVERITIES, ALERT_TYPES } from '../../../common/constants/alert.constants.js';

export class CreateAlertRuleDto {
  @IsIn(ALERT_TYPES)
  type!: (typeof ALERT_TYPES)[number];

  /** Omit for an org-wide rule. */
  @IsOptional() @IsUUID()
  schoolId?: string;

  @IsOptional() @IsInt() @Min(0)
  thresholdValue?: number;

  @IsOptional() @IsInt() @Min(1)
  thresholdDurationSeconds?: number;

  @IsOptional() @IsInt() @Min(0)
  cooldownSeconds?: number;

  @IsOptional() @IsIn(ALERT_SEVERITIES)
  severity?: (typeof ALERT_SEVERITIES)[number];

  @IsArray() @IsUUID(undefined, { each: true })
  recipientRoleIds!: string[];

  @IsArray() @IsIn(['PUSH', 'SMS', 'EMAIL', 'IN_APP'], { each: true })
  channels!: ('PUSH' | 'SMS' | 'EMAIL' | 'IN_APP')[];

  @IsOptional() @IsBoolean()
  notifyParents?: boolean;
}
