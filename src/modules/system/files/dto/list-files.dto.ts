import { IsIn, IsOptional } from 'class-validator';
import { PaginationQueryDto } from '../../../../common/dto/pagination.dto.js';
import { FILE_PURPOSES } from '../utils/file-rules.util.js';

export class ListFilesDto extends PaginationQueryDto {
  @IsOptional()
  @IsIn([...FILE_PURPOSES])
  purpose?: (typeof FILE_PURPOSES)[number];
}
