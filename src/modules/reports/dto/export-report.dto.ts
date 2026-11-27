import { IsIn } from 'class-validator';
import { ListReportDto } from './list-report.dto.js';

export class ExportReportDto extends ListReportDto {
  @IsIn(['xlsx', 'pdf'])
  format!: 'xlsx' | 'pdf';
}
