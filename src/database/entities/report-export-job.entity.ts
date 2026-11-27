import { Column, CreateDateColumn, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { SchemaMap } from '../../common/constants/schema-map.js';
import { OrganizationEntity } from './organization.entity.js';
import { SchoolEntity } from './school.entity.js';
import { UserEntity } from './user.entity.js';

@Entity({ name: 'report_export_jobs' })
export class ReportExportJobEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'organization_id', type: 'uuid' })
  organizationId: string;

  @ManyToOne(() => OrganizationEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'organization_id' })
  organization: OrganizationEntity;

  @Column({ name: SchemaMap.columns.siteId, type: 'uuid', nullable: true })
  schoolId: string | null;

  @ManyToOne(() => SchoolEntity, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: SchemaMap.columns.siteId })
  school: SchoolEntity | null;

  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user: UserEntity;

  @Column({ name: 'report_code', type: 'text' })
  reportCode: string;

  @Column({ type: 'text' })
  format: 'xlsx' | 'pdf';

  @Column({ type: 'jsonb', default: {} })
  filters: Record<string, string>;

  @Column({ type: 'text', default: 'PENDING' })
  status: 'PENDING' | 'RUNNING' | 'COMPLETED' | 'FAILED';

  @Column({ name: 'total_rows', type: 'int', default: 0 })
  totalRows: number;

  @Column({ name: 'file_path', type: 'text', nullable: true })
  filePath: string | null;

  @Column({ name: 'download_token', type: 'text', nullable: true })
  downloadToken: string | null;

  @Column({ name: 'download_expires_at', type: 'timestamptz', nullable: true })
  downloadExpiresAt: Date | null;

  @Column({ type: 'text', nullable: true })
  error: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @Column({ name: 'completed_at', type: 'timestamptz', nullable: true })
  completedAt: Date | null;
}
