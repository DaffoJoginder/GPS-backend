import { Column, CreateDateColumn, Entity, JoinColumn, ManyToOne, OneToMany, PrimaryGeneratedColumn } from 'typeorm';
import { SchemaMap } from '../../common/constants/schema-map.js';
import type { TripStatus } from '../../modules/transport/dto/list-trips.dto.js';
import { OrganizationEntity } from './organization.entity.js';
import { RouteEntity } from './route.entity.js';
import { SchoolEntity } from './school.entity.js';
import { TripStopEventEntity } from './trip-stop-event.entity.js';
import { UserEntity } from './user.entity.js';
import { VehicleEntity } from './vehicle.entity.js';

@Entity({ name: 'trips' })
export class TripEntity {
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

  @Column({ name: 'route_id', type: 'uuid' })
  routeId: string;

  @ManyToOne(() => RouteEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'route_id' })
  route: RouteEntity;

  @Column({ name: 'trip_date', type: 'date' })
  tripDate: string;

  @Column({ type: 'text', default: 'SCHEDULED' })
  status: TripStatus;

  @Column({ name: 'vehicle_id', type: 'uuid', nullable: true })
  vehicleId: string | null;

  @ManyToOne(() => VehicleEntity, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'vehicle_id' })
  vehicle: VehicleEntity | null;

  @Column({ name: 'driver_id', type: 'uuid', nullable: true })
  driverId: string | null;

  @ManyToOne(() => UserEntity, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'driver_id' })
  driver: UserEntity | null;

  @Column({ name: 'attendant_id', type: 'uuid', nullable: true })
  attendantId: string | null;

  @Column({ name: 'planned_start', type: 'timestamptz', nullable: true })
  plannedStart: Date | null;

  @Column({ name: 'planned_end', type: 'timestamptz', nullable: true })
  plannedEnd: Date | null;

  @Column({ name: 'started_at', type: 'timestamptz', nullable: true })
  startedAt: Date | null;

  @Column({ name: 'ended_at', type: 'timestamptz', nullable: true })
  endedAt: Date | null;

  @Column({ type: 'text', nullable: true })
  warning: string | null;

  @OneToMany(() => TripStopEventEntity, (row) => row.trip, { cascade: true })
  stopEvents: TripStopEventEntity[];

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
