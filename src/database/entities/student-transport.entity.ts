import { Column, CreateDateColumn, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { SchemaMap } from '../../common/constants/schema-map.js';
import { RouteEntity } from './route.entity.js';
import { StopEntity } from './stop.entity.js';
import { StudentEntity } from './student.entity.js';

@Entity({ name: SchemaMap.tables.passengerTransport })
export class StudentTransportEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: SchemaMap.columns.passengerId, type: 'uuid' })
  studentId: string;

  @ManyToOne(() => StudentEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: SchemaMap.columns.passengerId })
  student: StudentEntity;

  @Column({ name: 'pickup_route_id', type: 'uuid' })
  pickupRouteId: string;

  @ManyToOne(() => RouteEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'pickup_route_id' })
  pickupRoute: RouteEntity;

  @Column({ name: 'pickup_stop_id', type: 'uuid' })
  pickupStopId: string;

  @ManyToOne(() => StopEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'pickup_stop_id' })
  pickupStop: StopEntity;

  @Column({ name: 'drop_route_id', type: 'uuid' })
  dropRouteId: string;

  @ManyToOne(() => RouteEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'drop_route_id' })
  dropRoute: RouteEntity;

  @Column({ name: 'drop_stop_id', type: 'uuid' })
  dropStopId: string;

  @ManyToOne(() => StopEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'drop_stop_id' })
  dropStop: StopEntity;

  @Column({ name: 'valid_from', type: 'date' })
  validFrom: string;

  @Column({ name: 'valid_to', type: 'date', nullable: true })
  validTo: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
