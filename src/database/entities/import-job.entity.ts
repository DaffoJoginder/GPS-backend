import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';
import { SchemaMap } from '../../common/constants/schema-map.js';

@Entity({ name: 'import_jobs' })
export class ImportJobEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'organization_id', type: 'uuid' })
  organizationId: string;

  @Column({ name: SchemaMap.columns.siteId, type: 'uuid', nullable: true })
  schoolId: string | null;

  @Column({ name: 'job_type', type: 'text', default: 'STUDENTS' })
  jobType: 'STUDENTS' | 'STOPS' | 'ROUTES' | 'VEHICLES' | 'DEVICES' | 'REPORT_EXPORT';

  @Column({ type: 'text', default: 'COMPLETED' })
  status: 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED';

  @Column({ type: 'int', default: 0 })
  progress: number;

  @Column({ name: 'total_rows', type: 'int', default: 0 })
  totalRows: number;

  @Column({ type: 'int', default: 0 })
  committed: number;

  @Column({ type: 'int', default: 0 })
  failed: number;

  @Column({ name: 'error_csv', type: 'text', nullable: true })
  errorCsv: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @Column({ name: 'completed_at', type: 'timestamptz', nullable: true })
  completedAt: Date | null;
}
