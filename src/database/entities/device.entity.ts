import { Column, CreateDateColumn, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import type { DeviceProtocol, DeviceStatus } from '../../common/constants/platform.constants.js';
import { OrganizationEntity } from './organization.entity.js';

@Entity({ name: 'devices' })
export class DeviceEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'text', unique: true })
  imei: string;

  @Column({ name: 'sim_number', type: 'text', nullable: true })
  simNumber: string | null;

  @Column({ type: 'text' })
  protocol: DeviceProtocol;

  @Column({ type: 'text' })
  model: string;

  @Column({ type: 'text', default: 'IN_STOCK' })
  status: DeviceStatus;

  @Column({ name: 'organization_id', type: 'uuid', nullable: true })
  organizationId: string | null;

  @ManyToOne(() => OrganizationEntity, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'organization_id' })
  organization: OrganizationEntity | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
