import { IsIn } from 'class-validator';
import { SCHOOL_STATUS_ACTIONS, type SchoolStatusAction } from '../../../common/constants/school.constants.js';

export class SchoolStatusDto {
  @IsIn(SCHOOL_STATUS_ACTIONS)
  action!: SchoolStatusAction;
}
