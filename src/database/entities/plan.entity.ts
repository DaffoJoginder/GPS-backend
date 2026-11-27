import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import type { Industry } from '../../common/constants/industry.constants.js';

export interface PlanLimits {
  schools: number;
  vehicles: number;
  students: number;
  users: number;
  smsCredits: number;
  retentionDays: number;
}

@Entity({ name: 'plans' })
export class PlanEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'text' })
  name: string;

  @Column({ type: 'text', nullable: true })
  industry: Industry | null;

  @Column({ type: 'jsonb' })
  limits: PlanLimits;

  @Column({ name: 'feature_keys', type: 'text', array: true, default: '{}' })
  featureKeys: string[];

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
