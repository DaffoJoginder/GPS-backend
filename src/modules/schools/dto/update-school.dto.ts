import { PartialType } from '@nestjs/mapped-types';
import { CreateSchoolDto } from './create-school.dto.js';

/** Code is immutable after creation — it appears on printed ID cards and reports. */
export class UpdateSchoolDto extends PartialType(CreateSchoolDto) {}
