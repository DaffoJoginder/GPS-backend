import { IsBoolean, IsIn, IsOptional, IsString, ValidateIf } from 'class-validator';
import { ORG_STATUS_ACTIONS, type OrgStatusAction } from '../../../common/constants/platform.constants.js';

/** PLT-03. Cancelling requires an explicit confirmation flag. */
export class OrganizationStatusDto {
  @IsIn(ORG_STATUS_ACTIONS)
  action!: OrgStatusAction;

  @IsOptional() @IsString()
  reason?: string;

  @ValidateIf((dto: OrganizationStatusDto) => dto.action === 'CANCEL')
  @IsBoolean()
  confirm?: boolean;
}
