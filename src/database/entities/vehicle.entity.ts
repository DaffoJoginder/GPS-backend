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
import type { VehicleStatus } from '../../modules/fleet/utils/vehicle-status.util.js';
import { OrganizationEntity } from './organization.entity.js';
import { SchoolEntity } from './school.entity.js';

@Entity({ name: 'vehicles' })
export class VehicleEntity {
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

  @Column({ name: 'registration_number', type: 'text' })
  registrationNumber: string;

  @Column({ type: 'text' })
  type: string;

  @Column({ type: 'text', nullable: true })
  make: string | null;

  @Column({ type: 'text', nullable: true })
  model: string | null;

  @Column({ type: 'int', nullable: true })
  year: number | null;

  @Column({ name: 'seating_capacity', type: 'int' })
  seatingCapacity: number;

  @Column({ type: 'text', nullable: true })
  colour: string | null;

  @Column({ type: 'text', nullable: true })
  fuel: string | null;

  @Column({ name: 'overspeed_limit_kmh', type: 'int', nullable: true })
  overspeedLimitKmh: number | null;

  @Column({ type: 'text', default: 'ACTIVE' })
  status: VehicleStatus;

  @Column({ type: 'int', default: 0 })
  routes: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
