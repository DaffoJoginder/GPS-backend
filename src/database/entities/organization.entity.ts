import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import type { Industry, IndustryModule } from '../../common/constants/industry.constants.js';
import type { OrgStatus } from '../../common/constants/platform.constants.js';

@Entity({ name: 'organizations' })
export class OrganizationEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'text', unique: true })
  slug: string;

  @Column({ type: 'text' })
  name: string;

  @Column({ type: 'text', default: 'SCHOOL' })
  industry: Industry;

  @Column({ name: 'enabled_modules', type: 'text', array: true, default: '{}' })
  enabledModules: IndustryModule[];

  @Column({ type: 'text' })
  status: OrgStatus;

  @Column({ name: 'contact_email', type: 'text', nullable: true })
  contactEmail: string | null;

  @Column({ name: 'contact_phone', type: 'text', nullable: true })
  contactPhone: string | null;

  @Column({ name: 'status_reason', type: 'text', nullable: true })
  statusReason: string | null;

  @Column({ name: 'logo_url', type: 'text', nullable: true })
  logoUrl: string | null;

  @Column({ name: 'sms_credits_remaining', type: 'int', default: 5000 })
  smsCreditsRemaining: number;

  @Column({ name: 'default_settings', type: 'jsonb', nullable: true })
  defaultSettings: {
    overspeedLimitKmh?: number;
    notificationDefaults?: Record<string, boolean>;
    showDriverPhone?: boolean;
  } | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
