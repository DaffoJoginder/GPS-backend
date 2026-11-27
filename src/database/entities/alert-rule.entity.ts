import { Column, CreateDateColumn, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import type { AlertSeverity, AlertType } from '../../common/constants/alert.constants.js';
import { SchemaMap } from '../../common/constants/schema-map.js';
import { OrganizationEntity } from './organization.entity.js';
import { SchoolEntity } from './school.entity.js';

@Entity({ name: 'alert_rules' })
export class AlertRuleEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'organization_id', type: 'uuid' })
  organizationId: string;

  @ManyToOne(() => OrganizationEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'organization_id' })
  organization: OrganizationEntity;

  @Column({ name: SchemaMap.columns.siteId, type: 'uuid', nullable: true })
  schoolId: string | null;

  @ManyToOne(() => SchoolEntity, { onDelete: 'CASCADE', nullable: true })
  @JoinColumn({ name: SchemaMap.columns.siteId })
  school: SchoolEntity | null;

  @Column({ type: 'text' })
  type: AlertType;

  @Column({ name: 'threshold_value', type: 'int', nullable: true })
  thresholdValue: number | null;

  @Column({ name: 'threshold_duration_seconds', type: 'int', nullable: true })
  thresholdDurationSeconds: number | null;

  @Column({ name: 'cooldown_seconds', type: 'int', default: 300 })
  cooldownSeconds: number;

  @Column({ type: 'text' })
  severity: AlertSeverity;

  @Column({ name: 'recipient_role_ids', type: 'uuid', array: true, default: '{}' })
  recipientRoleIds: string[];

  @Column({ type: 'text', array: true, default: '{IN_APP}' })
  channels: string[];

  @Column({ name: 'notify_parents', type: 'boolean', default: false })
  notifyParents: boolean;

  @Column({ type: 'boolean', default: true })
  enabled: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
