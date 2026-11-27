import { IsIn } from 'class-validator';
import { USER_STATUS_ACTIONS, type UserStatusAction } from '../../../common/constants/rbac.constants.js';

export class UserStatusDto {
  @IsIn(USER_STATUS_ACTIONS)
  action!: UserStatusAction;
}
