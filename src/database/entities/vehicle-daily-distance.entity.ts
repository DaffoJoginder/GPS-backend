import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { VehicleEntity } from './vehicle.entity.js';

@Entity({ name: 'vehicle_daily_distance' })
export class VehicleDailyDistanceEntity {
  @PrimaryColumn({ name: 'vehicle_id', type: 'uuid' })
  vehicleId: string;

  @ManyToOne(() => VehicleEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'vehicle_id' })
  vehicle: VehicleEntity;

  @PrimaryColumn({ type: 'date' })
  day: string;

  @Column({ name: 'distance_m', type: 'double precision', default: 0 })
  distanceM: number;
}
