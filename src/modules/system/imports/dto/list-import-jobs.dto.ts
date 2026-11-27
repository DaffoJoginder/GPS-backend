import { IsIn, IsOptional } from 'class-validator';
import { PaginationQueryDto } from '../../../../common/dto/pagination.dto.js';
import { IMPORT_TEMPLATE_TYPES } from '../utils/import-templates.util.js';

export class ListImportJobsDto extends PaginationQueryDto {
  @IsOptional()
  @IsIn([...IMPORT_TEMPLATE_TYPES, 'REPORT_EXPORT'])
  jobType?: string;
}
