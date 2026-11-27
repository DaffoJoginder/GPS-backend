import { Column, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { RouteEntity } from './route.entity.js';
import { StopEntity } from './stop.entity.js';

@Entity({ name: 'route_stops' })
export class RouteStopEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'route_id', type: 'uuid' })
  routeId: string;

  @ManyToOne(() => RouteEntity, (route) => route.stops, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'route_id' })
  route: RouteEntity;

  @Column({ name: 'stop_id', type: 'uuid' })
  stopId: string;

  @ManyToOne(() => StopEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'stop_id' })
  stop: StopEntity;

  @Column({ type: 'int' })
  sequence: number;

  @Column({ name: 'scheduled_time', type: 'text' })
  scheduledTime: string;
}
