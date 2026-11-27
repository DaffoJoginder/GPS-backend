import { Column, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { StopEntity } from './stop.entity.js';
import { TripEntity } from './trip.entity.js';

export type TripStopStatus = 'PENDING' | 'ARRIVED' | 'DEPARTED' | 'SKIPPED';

@Entity({ name: 'trip_stop_events' })
export class TripStopEventEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'trip_id', type: 'uuid' })
  tripId: string;

  @ManyToOne(() => TripEntity, (trip) => trip.stopEvents, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'trip_id' })
  trip: TripEntity;

  @Column({ name: 'stop_id', type: 'uuid' })
  stopId: string;

  @ManyToOne(() => StopEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'stop_id' })
  stop: StopEntity;

  @Column({ type: 'int' })
  sequence: number;

  @Column({ name: 'scheduled_at', type: 'timestamptz' })
  scheduledAt: Date;

  @Column({ name: 'arrived_at', type: 'timestamptz', nullable: true })
  arrivedAt: Date | null;

  @Column({ name: 'departed_at', type: 'timestamptz', nullable: true })
  departedAt: Date | null;

  @Column({ name: 'delay_seconds', type: 'int', nullable: true })
  delaySeconds: number | null;

  @Column({ type: 'text', default: 'PENDING' })
  status: TripStopStatus;

  @Column({ name: 'dwell_started_at', type: 'timestamptz', nullable: true })
  dwellStartedAt: Date | null;
}
