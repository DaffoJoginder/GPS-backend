import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { SchemaMap } from '../../common/constants/schema-map.js';
import { OrganizationEntity } from './organization.entity.js';

@Entity({ name: SchemaMap.tables.sites })
export class SchoolEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'organization_id', type: 'uuid' })
  organizationId: string;

  @ManyToOne(() => OrganizationEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'organization_id' })
  organization: OrganizationEntity;

  @Column({ type: 'text' })
  name: string;

  @Column({ type: 'text' })
  code: string;

  @Column({ type: 'text', default: 'ACTIVE' })
  status: 'ACTIVE' | 'INACTIVE';

  @Column({ type: 'text', nullable: true })
  board: string | null;

  @Column({ type: 'text', default: '' })
  address: string;

  @Column({ type: 'double precision', nullable: true })
  latitude: number | null;

  @Column({ type: 'double precision', nullable: true })
  longitude: number | null;

  @Column({ type: 'text', default: 'Asia/Kolkata' })
  timezone: string;

  @Column({ type: 'jsonb', nullable: true })
  contacts: { name?: string; email?: string; phone?: string } | null;

  @Column({ type: 'jsonb', nullable: true })
  settings: { overspeedLimitKmh?: number; notificationDefaults?: Record<string, boolean> } | null;

  @Column({ type: 'int', default: 0 })
  vehicles: number;

  @Column({ type: 'int', default: 0 })
  routes: number;

  @Column({ name: SchemaMap.columns.passengersCount, type: 'int', default: 0 })
  students: number;

  @Column({ name: 'deleted_at', type: 'timestamptz', nullable: true })
  deletedAt: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
