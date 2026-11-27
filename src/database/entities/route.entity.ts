import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { SchemaMap } from '../../common/constants/schema-map.js';
import type { RouteDirection, RouteShift } from '../../modules/transport/dto/create-route.dto.js';
import { OrganizationEntity } from './organization.entity.js';
import { RouteStopEntity } from './route-stop.entity.js';
import { SchoolEntity } from './school.entity.js';
import { VehicleEntity } from './vehicle.entity.js';

@Entity({ name: 'routes' })
export class RouteEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'organization_id', type: 'uuid' })
  organizationId: string;

  @ManyToOne(() => OrganizationEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'organization_id' })
  organization: OrganizationEntity;

  @Column({ name: SchemaMap.columns.siteId, type: 'uuid' })
  schoolId: string;

  @ManyToOne(() => SchoolEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: SchemaMap.columns.siteId })
  school: SchoolEntity;

  @Column({ type: 'text' })
  code: string;

  @Column({ type: 'text' })
  name: string;

  @Column({ type: 'text' })
  shift: RouteShift;

  @Column({ type: 'text' })
  direction: RouteDirection;

  @Column({ name: 'days_of_week', type: 'int', array: true })
  daysOfWeek: number[];

  @Column({ name: 'default_vehicle_id', type: 'uuid', nullable: true })
  defaultVehicleId: string | null;

  @ManyToOne(() => VehicleEntity, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'default_vehicle_id' })
  defaultVehicle: VehicleEntity | null;

  @Column({ type: 'boolean', default: true })
  active: boolean;

  @Column({ name: 'distance_km', type: 'double precision', nullable: true })
  distanceKm: number | null;

  @Column({ name: 'duration_minutes', type: 'int', nullable: true })
  durationMinutes: number | null;

  @Column({ type: 'text', nullable: true })
  polyline: string | null;

  @OneToMany(() => RouteStopEntity, (row) => row.route, { cascade: true })
  stops: RouteStopEntity[];

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
