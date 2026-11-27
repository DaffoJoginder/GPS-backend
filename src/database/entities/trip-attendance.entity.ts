import { Column, CreateDateColumn, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { SchemaMap } from '../../common/constants/schema-map.js';
import { OrganizationEntity } from './organization.entity.js';
import { StopEntity } from './stop.entity.js';
import { StudentEntity } from './student.entity.js';
import { TripEntity } from './trip.entity.js';
import { UserEntity } from './user.entity.js';

@Entity({ name: 'trip_attendance' })
export class TripAttendanceEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'organization_id', type: 'uuid' })
  organizationId: string;

  @ManyToOne(() => OrganizationEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'organization_id' })
  organization: OrganizationEntity;

  @Column({ name: 'trip_id', type: 'uuid' })
  tripId: string;

  @ManyToOne(() => TripEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'trip_id' })
  trip: TripEntity;

  @Column({ name: SchemaMap.columns.passengerId, type: 'uuid' })
  studentId: string;

  @ManyToOne(() => StudentEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: SchemaMap.columns.passengerId })
  student: StudentEntity;

  @Column({ name: 'stop_id', type: 'uuid', nullable: true })
  stopId: string | null;

  @ManyToOne(() => StopEntity, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'stop_id' })
  stop: StopEntity | null;

  @Column({ type: 'text' })
  event: 'BOARDED' | 'ALIGHTED' | 'ABSENT';

  @Column({ name: 'marked_at', type: 'timestamptz' })
  markedAt: Date;

  @Column({ type: 'double precision', nullable: true })
  lat: number | null;

  @Column({ type: 'double precision', nullable: true })
  lng: number | null;

  @Column({ name: 'marked_by', type: 'uuid', nullable: true })
  markedBy: string | null;

  @ManyToOne(() => UserEntity, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'marked_by' })
  marker: UserEntity | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
