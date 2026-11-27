import { Column, CreateDateColumn, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import type { NotificationChannel, NotificationEventCode } from '../../common/constants/notification.constants.js';
import { OrganizationEntity } from './organization.entity.js';

@Entity({ name: 'notification_templates' })
export class NotificationTemplateEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'organization_id', type: 'uuid', nullable: true })
  organizationId: string | null;

  @ManyToOne(() => OrganizationEntity, { onDelete: 'CASCADE', nullable: true })
  @JoinColumn({ name: 'organization_id' })
  organization: OrganizationEntity | null;

  @Column({ name: 'event_code', type: 'text' })
  eventCode: NotificationEventCode;

  @Column({ type: 'text' })
  channel: NotificationChannel;

  @Column({ type: 'text' })
  language: string;

  @Column({ type: 'text' })
  body: string;

  @Column({ name: 'dlt_template_id', type: 'text', nullable: true })
  dltTemplateId: string | null;

  @Column({ name: 'is_system', type: 'boolean', default: false })
  isSystem: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
